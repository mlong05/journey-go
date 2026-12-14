package com.journeygo.modules.booking.support;

import com.journeygo.common.exception.AppException;
import com.journeygo.common.exception.ErrorCode;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Chuẩn hóa và kiểm tra số CCCD / Hộ chiếu của hành khách.
 *
 * <p>Quy tắc nghiệp vụ:
 * <ul>
 *   <li>Hành khách từ {@value #REQUIRED_MIN_AGE} tuổi trở lên (tính tại ngày khởi hành)
 *       BẮT BUỘC có số CCCD (12 chữ số) hoặc Hộ chiếu (6–20 ký tự chữ in hoa &amp; số, có ít nhất 1 chữ cái).</li>
 *   <li>Hành khách dưới {@value #REQUIRED_MIN_AGE} tuổi (chưa có CCCD) được phép để trống;
 *       nếu có nhập (mã định danh cá nhân / hộ chiếu) thì vẫn phải đúng định dạng.</li>
 * </ul>
 */
public final class PassengerIdentityValidator {

    public static final int REQUIRED_MIN_AGE = 14;

    private static final Pattern CCCD_OR_PASSPORT =
            Pattern.compile("^(\\d{12}|(?=.*[A-Z])[A-Z0-9]{6,20})$");

    private PassengerIdentityValidator() {
    }

    /**
     * Chuẩn hóa (xóa khoảng trắng, in hoa) và kiểm tra hợp lệ.
     *
     * @param raw            giá trị client gửi lên (có thể null/blank)
     * @param ageAtTour      tuổi hành khách tại ngày khởi hành (có thể null)
     * @param passengerLabel nhãn mô tả hành khách trong thông báo lỗi (VD: họ tên)
     * @return chuỗi đã chuẩn hóa, hoặc {@code null} nếu rỗng và được phép để trống
     */
    public static String normalizeAndValidate(String raw, Integer ageAtTour, String passengerLabel) {
        String normalized = raw == null ? "" : raw.replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
        boolean required = ageAtTour != null && ageAtTour >= REQUIRED_MIN_AGE;
        String who = (passengerLabel != null && !passengerLabel.isBlank())
                ? " (" + passengerLabel.trim() + ")"
                : "";

        if (normalized.isEmpty()) {
            if (required) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Hành khách từ " + REQUIRED_MIN_AGE + " tuổi trở lên" + who
                                + " bắt buộc nhập số CCCD (12 số) hoặc Hộ chiếu");
            }
            return null;
        }

        if (!CCCD_OR_PASSPORT.matcher(normalized).matches()) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Số CCCD / Hộ chiếu không hợp lệ" + who
                            + " — cần đúng 12 chữ số (CCCD) hoặc 6–20 ký tự chữ và số (Hộ chiếu)");
        }
        return normalized;
    }
}
