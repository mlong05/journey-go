package com.journeygo.modules.partnerapplication.importer;

/**
 * Bố cục chuẩn của file Excel đăng ký đối tác (.xlsx) — chỉ gồm các trường nhập liệu văn bản;
 * các trường có dropdown/lựa chọn (Chức vụ, Loại hình đối tác, Tỉnh/Thành phố, Phường/Xã,
 * Ngân hàng) được chọn trực tiếp trên biểu mẫu web.
 */
public final class PartnerImportLayout {

    public static final String SHEET_GUIDE = "Hướng dẫn";
    public static final String SHEET_DATA = "Hồ sơ đối tác";

    public static final long MAX_FILE_BYTES = 5L * 1024 * 1024;

    public enum Field {
        REPRESENTATIVE_NAME("Họ tên người đại diện",
                "Chỉ chứa chữ cái, tối thiểu 2 chữ cái, tối đa 150 ký tự.", false),
        PHONE("Số điện thoại",
                "Bắt đầu bằng số 0, gồm 10–11 chữ số (VD: 0901234567).", true),
        BUSINESS_NAME("Tên doanh nghiệp / cơ sở",
                "Tên pháp lý hoặc cơ sở kinh doanh, tối đa 200 ký tự.", false),
        TAX_CODE("Mã số thuế",
                "Đúng 10 chữ số (VD: 0101234567).", true),
        BUSINESS_REGISTRATION_INFO("Thông tin đăng ký kinh doanh",
                "Số GPKD / hộ kinh doanh, ngày cấp, nơi cấp (tối đa 500 ký tự).", false),
        ADDRESS_DETAIL("Chi tiết địa chỉ trụ sở",
                "Số nhà, tên đường, tòa nhà... (tối đa 255 ký tự).", false),
        BUSINESS_SCOPE("Phạm vi hoạt động",
                "Mô tả lĩnh vực, tuyến tour hoặc trải nghiệm cung cấp (tối đa 1000 ký tự).", false),
        BANK_ACCOUNT_NUMBER("Số tài khoản",
                "6–20 ký tự gồm chữ số hoặc chữ cái in hoa (VD: 0123456789).", true),
        BANK_ACCOUNT_HOLDER("Tên chủ tài khoản",
                "Nhập in hoa không dấu, trùng khớp chủ tài khoản ngân hàng (VD: NGUYEN VAN A).", false);

        public final String label;
        public final String note;
        public final boolean textFormat;

        Field(String label, String note, boolean textFormat) {
            this.label = label;
            this.note = note;
            this.textFormat = textFormat;
        }
    }

    private PartnerImportLayout() {
    }
}
