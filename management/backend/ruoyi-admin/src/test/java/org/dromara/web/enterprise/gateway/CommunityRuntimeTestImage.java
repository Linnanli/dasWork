package org.dromara.web.enterprise.gateway;

import org.testcontainers.containers.GenericContainer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

final class CommunityRuntimeTestImage {
    private CommunityRuntimeTestImage() {
    }

    static GenericContainer<?> container() {
        String image = System.getProperty("daswork.native.image", "daswork/litellm-community:1.109.1");
        return new GenericContainer<>(image).withImagePullPolicy(ignored -> false);
    }

    static void verifyPinned(GenericContainer<?> container) throws Exception {
        String expected = System.getProperty("daswork.native.expected-image-id", "");
        assertTrue(expected.matches("sha256:[0-9a-f]{64}"), "Use the local image ID from the acceptance record");
        assertEquals(expected, container.getDockerClient().inspectContainerCmd(container.getContainerId()).exec().getImageId());
        verify(container);
    }

    static void verify(GenericContainer<?> container) throws Exception {
        var labels = container.getDockerClient().inspectContainerCmd(container.getContainerId()).exec().getConfig().getLabels();
        assertEquals("community-v109", labels.get("org.daswork.litellm-runtime"));
        var check = container.execInContainer("python", "-c", """
            import os
            from importlib.metadata import version
            from importlib.util import find_spec

            assert version("litellm") == "1.109.1"
            assert find_spec("daswork_enterprise") is not None
            assert find_spec("litellm_enterprise") is None
            assert "LITELLM_LICENSE" not in os.environ
            """);
        assertEquals(0, check.getExitCode(), "Expected LiteLLM 1.109.1 and the community extension");
    }
}
