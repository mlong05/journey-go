package com.journeygo.security.oauth2;

import lombok.Getter;
import lombok.Setter;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * Dữ liệu của {@link org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest}
 * được lưu trong cookie — bản JSON thuần (KHÔNG dùng Java Serialization).
 *
 * <p>⚠️ SECURITY (SEC-01): payload này do client gửi lên ⇒ server PHẢI xác thực chữ ký
 * HMAC trước khi dùng (xem {@link CookieUtils#deserialize}).
 *
 * <p>⚠️ Class này <b>không</b> implement {@link java.io.Serializable} — cố tình, để
 * không ai vô tình quay lại dùng Java Serialization cho cookie.
 *
 * <p>Trường {@code attributes} giữ nguyên các attribute mà Spring Security gắn vào
 * authorization request — quan trọng nhất là {@code registration_id}, dùng để tra
 * client registration khi hoàn tất luồng OAuth2.
 */
@Getter
@Setter
public class OAuth2AuthorizationRequestPayload {

    /** Attribute chứa id của client registration (VD: "google"). */
    public static final String REGISTRATION_ID_ATTRIBUTE = "registration_id";

    private String authorizationUri;
    private String grantType;
    private String responseType;
    private String clientId;
    private String redirectUri;
    private Set<String> scopes = new LinkedHashSet<>();
    private String state;
    private Map<String, Object> additionalParameters = new LinkedHashMap<>();
    private Map<String, Object> attributes = new LinkedHashMap<>();

    /**
     * Chuyển từ đối tượng của Spring Security sang payload JSON.
     */
    public static OAuth2AuthorizationRequestPayload from(
            org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest request) {
        OAuth2AuthorizationRequestPayload payload = new OAuth2AuthorizationRequestPayload();
        payload.authorizationUri = request.getAuthorizationUri();
        payload.grantType = request.getGrantType() != null ? request.getGrantType().getValue() : null;
        payload.responseType = request.getResponseType() != null ? request.getResponseType().getValue() : null;
        payload.clientId = request.getClientId();
        payload.redirectUri = request.getRedirectUri();
        payload.scopes = request.getScopes() != null ? new LinkedHashSet<>(request.getScopes()) : new LinkedHashSet<>();
        payload.state = request.getState();
        payload.additionalParameters = request.getAdditionalParameters() != null
                ? new LinkedHashMap<>(request.getAdditionalParameters())
                : new LinkedHashMap<>();
        payload.attributes = request.getAttributes() != null
                ? new LinkedHashMap<>(request.getAttributes())
                : new LinkedHashMap<>();
        return payload;
    }

    /**
     * Chuyển ngược lại đối tượng của Spring Security để framework dùng tiếp.
     */
    public org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest toAuthorizationRequest() {
        org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest.Builder builder =
                org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest.authorizationCode()
                        .authorizationUri(authorizationUri)
                        .clientId(clientId)
                        .redirectUri(redirectUri)
                        .state(state)
                        .attributes(attributes)
                        .additionalParameters(additionalParameters);
        if (scopes != null && !scopes.isEmpty()) {
            builder.scopes(scopes);
        }
        return builder.build();
    }

    /**
     * Id của client registration (VD: "google") — lấy từ attributes.
     */
    public String registrationId() {
        if (attributes == null) {
            return null;
        }
        Object value = attributes.get(REGISTRATION_ID_ATTRIBUTE);
        return value != null ? String.valueOf(value) : null;
    }
}
