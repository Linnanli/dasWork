package org.dromara.web.enterprise;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.ConstraintViolationException;
import org.redisson.client.RedisException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.dao.DataAccessException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.UUID;

@Configuration
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseGateConfig implements WebMvcConfigurer {
    @Bean
    public FilterRegistrationBean<EnterpriseGateFilter> enterpriseGate(EnterpriseAuthService auth, EnterpriseSessions sessions,
        @Value("${enterprise.desktop-release.token:}") String desktopReleaseToken) {
        FilterRegistrationBean<EnterpriseGateFilter> registration = new FilterRegistrationBean<>();
        registration.setFilter(new EnterpriseGateFilter(auth, sessions, desktopReleaseToken));
        registration.setName("enterpriseGate"); registration.addUrlPatterns("/*");
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE + 1);
        return registration;
    }

    @Override
    public void extendHandlerExceptionResolvers(List<HandlerExceptionResolver> resolvers) {
        resolvers.addFirst((request, response, handler, failure) -> {
            if (!request.getServletPath().startsWith("/enterprise/ai/")) return null;
            boolean missingRoute = failure instanceof NoHandlerFoundException || failure instanceof NoResourceFoundException;
            if (!missingRoute && !(failure instanceof HttpRequestMethodNotSupportedException)) return null;
            var routing = (ErrorResponse) failure;
            routing.getHeaders().forEach((name, values) -> values.forEach(value -> response.addHeader(name, value)));
            var error = missingRoute ? new EnterpriseException("ROUTE_NOT_FOUND", 404, "请求地址不存在")
                : new EnterpriseException("METHOD_NOT_ALLOWED", 405, "此入口不支持该请求方式");
            try {
                EnterpriseGateFilter.writeError(response, error, response.getHeader("X-Correlation-Id"));
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            return new ModelAndView();
        });
    }

    @RestControllerAdvice(basePackages = "org.dromara.web.enterprise")
    @org.springframework.core.annotation.Order(Ordered.HIGHEST_PRECEDENCE)
    public static class Errors {
        private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(Errors.class);
        @ExceptionHandler(EnterpriseException.class)
        public void businessError(EnterpriseException failure, HttpServletResponse response) throws IOException {
            write(response, failure);
        }

        @ExceptionHandler({DataAccessException.class, RedisException.class})
        public void dependencyError(Exception ignored, HttpServletResponse response) throws IOException {
            write(response, new EnterpriseException("SERVICE_UNAVAILABLE", 503, "业务状态暂时无法核验，请稍后重试"));
        }

        @ExceptionHandler(MaxUploadSizeExceededException.class)
        public void oversizedUpload(MaxUploadSizeExceededException ignored, HttpServletResponse response) throws IOException {
            write(response, new EnterpriseException("FILE_TOO_LARGE", 413, "上传文件超出大小限制"));
        }

        @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentNotValidException.class,
            BindException.class, ConstraintViolationException.class, MethodArgumentTypeMismatchException.class,
            MissingServletRequestParameterException.class, MultipartException.class})
        public void invalidInput(Exception ignored, HttpServletResponse response) throws IOException {
            // Parser exception messages can embed the submitted credential. Never log or return them.
            write(response, new EnterpriseException("VALIDATION_ERROR", 400, "请求格式或参数无效"));
        }

        @ExceptionHandler(Exception.class)
        public void internalError(Exception failure, HttpServletResponse response) throws IOException {
            var location = java.util.Arrays.stream(failure.getStackTrace())
                .filter(frame -> frame.getClassName().startsWith("org.dromara.web.enterprise."))
                .findFirst().orElse(null);
            Throwable cause = org.springframework.core.NestedExceptionUtils.getMostSpecificCause(failure);
            String sqlState = cause instanceof java.sql.SQLException sql ? sql.getSQLState() : null;
            LOG.error("Enterprise request failed correlation={} exception={} checkpoint={} sqlState={}", response.getHeader("X-Correlation-Id"),
                failure.getClass().getSimpleName(), location, sqlState);
            write(response, new EnterpriseException("INTERNAL_ERROR", 500, "请求未完成，请使用关联编号联系部署负责人"));
        }

        private static void write(HttpServletResponse response, EnterpriseException failure) throws IOException {
            String correlation = response.getHeader("X-Correlation-Id");
            if (correlation == null) correlation = UUID.randomUUID().toString();
            EnterpriseGateFilter.writeError(response, failure, correlation);
        }
    }
}
