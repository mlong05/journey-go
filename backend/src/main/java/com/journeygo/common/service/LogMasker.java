package com.journeygo.common.service;

/**
 * ⚠️ SECURITY (1.2.3) — Che bớt dữ liệu nhạy cảm trước khi ghi log.
 */
public final class LogMasker {

    private LogMasker() {
    }

    /**
     * Che bớt mã OTP khi ghi log — chỉ hiện 2 ký tự đầu + 2 ký tự cuối.
     *
     * <p>Đủ để tra cứu/sửa lỗi mà không lộ mã dùng được.
     */
    public static String maskOtp(String otp) {
        if (otp == null || otp.isBlank()) {
            return "***";
        }
        if (otp.length() <= 4) {
            return "***";
        }
        return otp.substring(0, 2) + "****" + otp.substring(otp.length() - 2);
    }
}
