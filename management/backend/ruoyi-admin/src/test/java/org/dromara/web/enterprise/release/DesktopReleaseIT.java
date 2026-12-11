package org.dromara.web.enterprise.release;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.common.json.config.JacksonConfig;
import org.dromara.web.enterprise.EnterpriseAuthService;
import org.dromara.web.enterprise.EnterpriseGateConfig;
import org.dromara.web.enterprise.EnterpriseGateFilter;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Tag("integration")
@Testcontainers
class DesktopReleaseIT {
    private static final String PUBLIC = DesktopReleaseController.PUBLIC_PATH;
    private static final String PUBLISH = DesktopReleaseController.PUBLISH_PATH;
    private static final String TOKEN = "desktop-test-bearer";
    private static final String PASSWORD = UUID.randomUUID().toString();
    private static final JsonMapper JSON = JsonMapper.builder()
        .addModule(new JacksonConfig().registerJavaTimeModule()).build();
    // Publication assumes CI validated the signature. These cases exercise the backend and its routing.
    private static final String CONNECTION = "--dw1~10.20.30.40~" + "A".repeat(86);
    private static final List<String> SUFFIXES = List.of(
        "-x64.pkg", "-arm64.pkg", "-x64-setup.exe", "-x86_64.AppImage", "-amd64.deb", "-amd64.snap");

    @Container
    static final GenericContainer<?> POSTGRES = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "desktop_release_test")
        .withEnv("POSTGRES_USER", "desktop_release_test")
        .withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @BeforeAll
    static void registerMapper() {
        var beans = new DefaultListableBeanFactory();
        beans.registerSingleton("jsonMapper", JSON);
        new SpringUtil().postProcessBeanFactory(beans);
    }

    @Test
    void publishesCompleteVersionsAndKeepsAnonymousRangeLinks(@TempDir Path packages) throws Exception {
        var database = new DriverManagerDataSource(
            "jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getMappedPort(5432) + "/desktop_release_test",
            "desktop_release_test", PASSWORD);
        new ResourceDatabasePopulator(new FileSystemResource(
            "../../database/enterprise/migrations/V071__desktop_client_releases.sql")).execute(database);
        var jdbc = new JdbcTemplate(database);
        var store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(database), null);
        var releases = new DesktopReleaseService(store, packages.toString());
        var gate = new EnterpriseGateFilter(mock(EnterpriseAuthService.class), mock(EnterpriseSessions.class), TOKEN);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new DesktopReleaseController(releases))
            .setControllerAdvice(new EnterpriseGateConfig.Errors()).addFilters(gate).build();

        mvc.perform(get(PUBLIC).servletPath(PUBLIC)).andExpect(status().isNoContent());
        mvc.perform(post(PUBLISH).servletPath(PUBLISH).contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isUnauthorized());

        var first = files("1.9.0");
        submit(mvc, "1.9.0", first, 1).andExpect(status().isConflict());
        mvc.perform(get(PUBLIC).servletPath(PUBLIC)).andExpect(status().isNoContent());
        String firstUpload = uploadPath(first.getFirst());
        mvc.perform(put(firstUpload).servletPath(firstUpload).contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content(first.getFirst().bytes()))
            .andExpect(status().isUnauthorized());
        mvc.perform(put(firstUpload).servletPath(firstUpload).header("Authorization", "Bearer " + TOKEN)
                .contentType(MediaType.APPLICATION_OCTET_STREAM).content("bad artifact"))
            .andExpect(status().isUnprocessableContent());
        try (var entries = Files.list(packages)) {
            assertEquals(0, entries.count());
        }

        upload(mvc, first);
        submit(mvc, "1.9.0", first, 1).andExpect(status().isOk());
        submit(mvc, "1.9.0", first, 2).andExpect(status().isOk());
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_desktop_release", Integer.class));
        var data = mvc.perform(get(PUBLIC).servletPath(PUBLIC))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.version").value("1.9.0"))
            .andExpect(jsonPath("$.assets.length()").value(6))
            .andExpect(jsonPath("$.assets[0].format").value("pkg"))
            .andReturn().getResponse().getContentAsByteArray();
        String file = PUBLIC + "/files/" + JSON.readTree(data).get("assets").get(0).get("id").asText();
        String name = "daswork-1.9.0-x64" + CONNECTION + ".pkg";
        mvc.perform(head(file).servletPath(file))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Disposition", "attachment; filename=\"" + name + "\""));
        mvc.perform(get(file).servletPath(file).header("Range", "bytes=0-3"))
            .andExpect(status().isPartialContent())
            .andExpect(header().string("Content-Range", "bytes 0-3/" + first.getFirst().bytes().length))
            .andExpect(content().bytes("dasw".getBytes(StandardCharsets.UTF_8)));

        var next = files("1.10.0");
        submit(mvc, "1.10.0", next, 3).andExpect(status().isConflict());
        mvc.perform(get(PUBLIC).servletPath(PUBLIC)).andExpect(jsonPath("$.version").value("1.9.0"));
        upload(mvc, next);
        submit(mvc, "1.10.0", next, 3).andExpect(status().isOk());
        mvc.perform(get(PUBLIC).servletPath(PUBLIC).param("major", "1"))
            .andExpect(jsonPath("$.version").value("1.10.0"));
        mvc.perform(get(PUBLIC).servletPath(PUBLIC).param("major", "2")).andExpect(status().isNoContent());
        mvc.perform(get(file).servletPath(file)).andExpect(content().bytes(first.getFirst().bytes()));
    }

    private static List<Installer> files(String version) throws Exception {
        List<Installer> files = new ArrayList<>();
        for (String suffix : SUFFIXES) {
            String name = "daswork-" + version + suffix;
            byte[] bytes = name.getBytes(StandardCharsets.UTF_8);
            String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            files.add(new Installer(new DesktopReleaseService.AssetInput(name, sha, bytes.length), bytes));
        }
        return files;
    }

    private static String uploadPath(Installer installer) {
        return PUBLISH + "/assets/" + installer.asset().sha256();
    }

    private static void upload(MockMvc mvc, List<Installer> packages) throws Exception {
        for (Installer installer : packages) {
            String path = uploadPath(installer);
            mvc.perform(put(path).servletPath(path).header("Authorization", "Bearer " + TOKEN)
                    .contentType(MediaType.APPLICATION_OCTET_STREAM).content(installer.bytes()))
                .andExpect(status().isNoContent());
        }
    }

    private static org.springframework.test.web.servlet.ResultActions submit(
        MockMvc mvc, String version, List<Installer> packages, long run) throws Exception {
        var request = new DesktopReleaseService.PublishRequest(version, "update", "daswork/repo", "release/1",
            "a".repeat(40), 1, run, CONNECTION, packages.stream().map(Installer::asset).toList());
        return mvc.perform(post(PUBLISH).servletPath(PUBLISH).header("Authorization", "Bearer " + TOKEN)
            .contentType(MediaType.APPLICATION_JSON).content(JSON.writeValueAsBytes(request)));
    }

    private record Installer(DesktopReleaseService.AssetInput asset, byte[] bytes) {}
}
