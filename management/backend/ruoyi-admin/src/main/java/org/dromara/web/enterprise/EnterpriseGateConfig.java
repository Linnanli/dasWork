package org.dromara.web.enterprise;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.ConstraintViolationException;
import org.redisson.client.RedisException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.dao.DataAccessException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;

import java.io.IOException;
import java.util.UUID;

@Configuration
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseGateConfig {
    @Bean
    public FilterRegistrationBean<EnterpriseGateFilter> enterpriseGate(EnterpriseAuthService auth, EnterpriseSessions sessions) {
        FilterRegistrationBean<EnterpriseGateFilter> registration = new FilterRegistrationBean<>();
        registration.setFilter(new EnterpriseGateFilter(auth, sessions));
        registration.setName("enterpriseGate"); registration.addUrlPatterns("/*");
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE + 1);
        return registration;
    }

    @RestControllerAdvice(basePackages = "org.dromara.web.enterprise")
    @org.springframework.core.annotation.Order(Ordered.HIGHEST_PRECEDENCE)
    public static class Errors {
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
        public void internalError(Exception ignored, HttpServletResponse response) throws IOException {
            write(response, new EnterpriseException("INTERNAL_ERROR", 500, "请求未完成，请使用关联编号联系部署负责人"));
        }

        private static void write(HttpServletResponse response, EnterpriseException failure) throws IOException {
            String correlation = response.getHeader("X-Correlation-Id");
            if (correlation == null) correlation = UUID.randomUUID().toString();
            EnterpriseGateFilter.writeError(response, failure, correlation);
        }
    }
}
