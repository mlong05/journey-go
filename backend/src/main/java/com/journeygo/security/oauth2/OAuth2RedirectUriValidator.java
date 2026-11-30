package com.journeygo.security.oauth2;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.util.Arrays;
import java.util.List;

/**
 * Kiểm tra redirect URI của luồng OAuth2.
 *
 * <p>⚠️ SECURITY (SEC-02 — open redirect): TRƯỚC đây chỉ so khớp host + port nên:
 * <ul>
 *   <li>{@code https} bị đổi thành {@code http} (mất mã hoá TLS) vẫn qua được;</li>
 *   <li>path bị bỏ qua hoàn toàn ⇒ có thể trỏ sang {@code /admin/...};</li>
 *   <li>URI tương đối ({@code //evil.com}) không bị chặn.</li>
 * </ul>
 *
 * <p>Nay so khớp CHẶT: scheme + host + port + path (path được cấu hình là tiền tố).
 * Với custom app scheme (deep link mobile) so scheme + host + path.
 */
@Slf4j
@Component
public class OAuth2RedirectUriValidator {

    @Value("${app.oauth2.authorized-redirect-uris:http://localhost:3000/oauth2/redirect,http://127.0.0.1:3000/oauth2/redirect}")
    private String[] authorizedRedirectUris;

    /**
     * Kiểm tra redirect URI có nằm trong danh sách được phép không.
     *
     * @param uri URI cần kiểm tra.
     * @return true nếu được phép.
     */
    public boolean isAuthorized(String uri) {
        if (uri == null || uri.isBlank()) {
            return false;
        }

        URI clientRedirectUri;
        try {
            clientRedirectUri = URI.create(uri.trim());
        } catch (IllegalArgumentException e) {
            log.warn("Malformed redirect URI: {}", uri);
            return false;
        }

        // URI phải có scheme ⇒ chặn đường dẫn tương đối (protocol-relative "//evil.com").
        if (clientRedirectUri.getScheme() == null || clientRedirectUri.getScheme().isBlank()) {
            return false;
        }

        List<String> authorizedUris = Arrays.asList(authorizedRedirectUris);

        return authorizedUris.stream().anyMatch(authorizedUri -> {
            try {
                URI authorizedURI = URI.create(authorizedUri.trim());

                // 1. Custom App Scheme (Mobile Deep Link) như: journeygo://oauth2/redirect
                if (authorizedURI.getScheme() != null
                        && !authorizedURI.getScheme().equalsIgnoreCase("http")
                        && !authorizedURI.getScheme().equalsIgnoreCase("https")) {
                    return matchesCustomScheme(authorizedURI, clientRedirectUri);
                }

                // 2. HTTP / HTTPS Web URLs — so khớp CHẶT scheme + host + port + path.
                return matchesHttpUri(authorizedURI, clientRedirectUri);
            } catch (Exception ex) {
                log.warn("Error parsing authorized redirect URI: {}", authorizedUri, ex);
                return false;
            }
        });
    }

    /**
     * Khớp custom scheme (deep link): scheme + host + path phải khớp.
     */
    private boolean matchesCustomScheme(URI authorizedURI, URI clientRedirectUri) {
        boolean schemeMatch = authorizedURI.getScheme().equalsIgnoreCase(clientRedirectUri.getScheme());
        boolean hostMatch = authorizedURI.getHost() == null
                || authorizedURI.getHost().equalsIgnoreCase(clientRedirectUri.getHost());
        boolean pathMatch = authorizedURI.getPath() == null || authorizedURI.getPath().isEmpty()
                || authorizedURI.getPath().equalsIgnoreCase(clientRedirectUri.getPath());
        return schemeMatch && hostMatch && pathMatch;
    }

    /**
     * Khớp HTTP(S): scheme + host + port + path đều phải khớp.
     *
     * <p>⚠️ So khớp path dùng "path được cấu hình là tiền tố của path client" ⇒ cho phép
     * thêm query/route con (VD cấu hình {@code /oauth2/redirect}, client gọi
     * {@code /oauth2/redirect?foo=bar}) nhưng KHÔNG cho phép trỏ sang path khác.
     */
    private boolean matchesHttpUri(URI authorizedURI, URI clientRedirectUri) {
        if (authorizedURI.getHost() == null) {
            return false;
        }
        // Scheme phải khớp CHÍNH XÁC (kể cả https vs http).
        if (!authorizedURI.getScheme().equalsIgnoreCase(clientRedirectUri.getScheme())) {
            return false;
        }
        if (!authorizedURI.getHost().equalsIgnoreCase(clientRedirectUri.getHost())) {
            return false;
        }
        if (authorizedURI.getPort() != clientRedirectUri.getPort()) {
            return false;
        }
        String authorizedPath = authorizedURI.getPath() == null ? "" : authorizedURI.getPath();
        String clientPath = clientRedirectUri.getPath() == null ? "" : clientRedirectUri.getPath();
        if (authorizedPath.isEmpty()) {
            return true;
        }
        return clientPath.equals(authorizedPath) || clientPath.startsWith(authorizedPath + "/");
    }
}
