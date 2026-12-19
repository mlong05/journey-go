package com.journeygo.modules.tour.dto.wizard;

import com.journeygo.modules.tour.entity.GuestType;
import com.journeygo.modules.tour.entity.QuestionType;
import com.journeygo.modules.tour.entity.TourFormat;
import com.journeygo.modules.tour.entity.VideoSource;
import com.journeygo.modules.tour.entity.enums.TourVisibility;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Request của luồng tạo tour 5 bước.
 *
 * <p>Đây là dữ liệu <b>lưu nháp</b> (tự động lưu): chỉ giới hạn độ dài / miền giá trị, cho phép
 * thiếu trường. Điều kiện đầy đủ được kiểm tra khi gửi duyệt ({@code TourSubmissionValidator}).
 */
public final class TourWizardRequests {

    private TourWizardRequests() {}

    @Schema(description = "Tạo bản nháp tour mới")
    public record CreateDraft(
            @Schema(description = "Tên tour — không bắt buộc khi tạo bản nháp (điền ở bước 1, kiểm tra khi gửi duyệt)",
                    example = "Theo chân thợ mộc khám phá kiến trúc gỗ Hội An")
            @Size(max = 80, message = "Tên tour tối đa 80 ký tự")
            String title,

            @Schema(description = "Quyền xem tour: ALL (mặc định) hoặc SPECIFIC_USER (chỉ khách hàng được chỉ định)")
            TourVisibility visibility,

            @Schema(description = "Email người dùng duy nhất được xem và mua tour khi visibility = SPECIFIC_USER")
            @Email(message = "Email người dùng chỉ định không đúng định dạng")
            @Size(max = 100)
            String specificUserEmail,

            @Schema(description = "ID yêu cầu tạo tour của khách (nếu tour này được tạo theo yêu cầu)")
            Long tourRequestId
    ) {
        public CreateDraft(String title) {
            this(title, TourVisibility.ALL, null, null);
        }
    }

    @Schema(description = "Bước 1 — Thông tin cơ bản")
    public record BasicInfo(
            @Size(max = 80, message = "Tên tour tối đa 80 ký tự") String title,
            @Schema(description = "Quyền xem tour: ALL hoặc SPECIFIC_USER") TourVisibility visibility,
            @Schema(description = "Email người dùng chỉ định khi visibility = SPECIFIC_USER")
            @Email(message = "Email người dùng chỉ định không đúng định dạng") @Size(max = 100) String specificUserEmail,
            @Schema(description = "ID yêu cầu tạo tour của khách") Long tourRequestId,
            @Schema(description = "DAY_TRIP (trong ngày) hoặc MULTI_DAY (nhiều ngày)") TourFormat tourFormat,
            @Schema(description = "Thời lượng tour trong ngày (phút), ví dụ 270 = 4 giờ 30 phút")
            @Min(value = 1, message = "Thời lượng phải lớn hơn 0") @Max(value = 1439, message = "Tour trong ngày phải dưới 24 giờ")
            Integer durationMinutes,
            @Min(value = 1, message = "Số ngày phải lớn hơn 0") @Max(value = 60) Integer durationDays,
            @Min(value = 0, message = "Số đêm không được âm") @Max(value = 60) Integer durationNights,
            @Schema(description = "Tour nhiều ngày có bao gồm lưu trú qua đêm hay không") Boolean accommodationIncluded,
            @Schema(description = "Loại hình lưu trú (khi accommodationIncluded = true)") @Size(max = 200) String accommodation,
            @Schema(description = "ID khu vực (Admin quản lý)") Long regionId,
            @Schema(description = "ID chủ đề (Admin quản lý)") Long themeId,
            @Size(max = 10000) String description,
            @Schema(description = "3–5 điểm nổi bật")
            @Size(max = 5, message = "Tối đa 5 điểm nổi bật") List<@Size(max = 300) String> highlights,
            @Schema(description = "5 ảnh tour (không gồm ảnh bìa) — cần đúng 5 ảnh khi gửi duyệt")
            @Size(max = 30, message = "Tối đa 30 ảnh") List<@Size(max = 1000) String> images,
            @Schema(description = "Ảnh bìa riêng — không trùng với 5 ảnh tour")
            @Size(max = 1000) String coverImageUrl,
            @Schema(description = "Lịch trình theo ngày (tour trong ngày: 1 mục)")
            @Valid @Size(max = 60, message = "Tối đa 60 ngày") List<ItineraryDayItem> itinerary,
            @Schema(description = "Những thông tin cần lưu ý — Giá tour bao gồm")
            @Size(max = 5000) String priceIncludes,
            @Schema(description = "Những thông tin cần lưu ý — Giá tour không bao gồm")
            @Size(max = 5000) String priceExcludes,
            @Schema(description = "Những thông tin cần lưu ý — Trường hợp bất khả kháng")
            @Size(max = 5000) String forceMajeure,
            @Schema(description = "Những thông tin cần lưu ý — Chính sách hỗ trợ hoàn tiền")
            @Size(max = 5000) String refundPolicy,
            @Schema(description = "Những thông tin cần lưu ý — Liên hệ")
            @Size(max = 2000) String contactInfo
    ) {
        public BasicInfo(String title, TourFormat tourFormat, Integer durationMinutes, Integer durationDays,
                         Integer durationNights, Long regionId, Long themeId, String description,
                         List<String> highlights, List<String> images, String coverImageUrl,
                         List<ItineraryDayItem> itinerary, String priceIncludes, String priceExcludes,
                         String forceMajeure, String refundPolicy, String contactInfo) {
            this(title, TourVisibility.ALL, null, null, tourFormat, durationMinutes, durationDays,
                    durationNights, null, null, regionId, themeId, description, highlights, images, coverImageUrl,
                    itinerary, priceIncludes, priceExcludes, forceMajeure, refundPolicy, contactInfo);
        }
    }

    @Schema(description = "Một ngày trong lịch trình (dạng chữ)")
    public record ItineraryDayItem(
            @Schema(description = "Chặng, ví dụ \"Sapa – Fansipan\"") @Size(max = 200) String title,
            @Schema(description = "Hoạt động chính") @Size(max = 500) String mainActivity,
            @Schema(description = "Nội dung: mỗi dòng một ý, **chữ** để in đậm") @Size(max = 5000) String content
    ) {}

    @Schema(description = "Bước 4 — Lịch trình theo ngày (tour trong ngày: 1 mục)")
    public record Itinerary(
            @Valid @Size(max = 60, message = "Tối đa 60 ngày") List<ItineraryDayItem> itinerary
    ) {}

    @Schema(description = "Giá của một loại khách")
    public record PriceItem(
            @NotNull(message = "Loại khách không được để trống") GuestType guestType,
            @DecimalMin(value = "0", message = "Giá không được âm") @Digits(integer = 10, fraction = 2) BigDecimal price,
            @Schema(description = "Loại khách này chiếm 1 chỗ trong slot") Boolean countsTowardSlot
    ) {}

    @Schema(description = "Bước 2 — Giá vé, số chỗ, chính sách hủy")
    public record Pricing(
            @Valid @Size(max = 4) List<PriceItem> prices,
            @Min(value = 1, message = "Số chỗ tối đa mỗi suất phải lớn hơn 0") @Max(value = 10000) Integer maxGuestsPerSlot,
            @Size(max = 5000) String cancellationPolicy
    ) {}

    @Schema(description = "Một đáp án")
    public record AnswerItem(
            @Size(max = 1000) String content,
            @Schema(description = "Đáp án đúng (câu xếp thứ tự: bỏ qua, thứ tự đúng = thứ tự trong mảng)") Boolean correct,
            @Schema(description = "Câu chọn ảnh: ảnh của đáp án. Câu nối cột: ảnh kèm cột A (không bắt buộc)") @Size(max = 1000) String imageUrl,
            @Schema(description = "Câu nối cột: nội dung cột B ghép đúng với dòng này") @Size(max = 1000) String matchText
    ) {
        public AnswerItem(String content, Boolean correct) {
            this(content, correct, null, null);
        }

        public AnswerItem(String content, Boolean correct, String imageUrl) {
            this(content, correct, imageUrl, null);
        }
    }

    @Schema(description = "Câu hỏi. Quiz: MULTIPLE_CHOICE | IMAGE_CHOICE | ORDERING | NUMBER; câu hỏi sau trải nghiệm luôn là nhập chữ (trường type bị bỏ qua)")
    public record QuestionItem(
            @Schema(description = "Dạng câu quiz (bỏ trống = trắc nghiệm). Câu sau trải nghiệm: bỏ qua")
            QuestionType type,
            @Size(max = 2000) String content,
            @Schema(description = "Trắc nghiệm / chọn ảnh: đúng 4 đáp án, 1 đúng. Xếp thứ tự: 3–5 mục theo thứ tự đúng")
            @Valid @Size(max = 5, message = "Tối đa 5 đáp án") List<AnswerItem> answers,
            @Schema(description = "Câu hỏi sau trải nghiệm (nhập chữ): đáp án đúng; nhiều đáp án chấp nhận cách nhau bằng dấu ;")
            @Size(max = 2000) String referenceAnswer,
            @Schema(description = "Giải thích ngắn hiện cho du khách sau khi trả lời (không bắt buộc)")
            @Size(max = 2000) String explanation,
            @Schema(description = "Câu NUMBER: giá trị nhỏ nhất của thanh trượt") Integer numberMin,
            @Schema(description = "Câu NUMBER: giá trị lớn nhất của thanh trượt") Integer numberMax,
            @Schema(description = "Câu NUMBER: đáp án đúng") Integer numberCorrect,
            @Schema(description = "Câu NUMBER: sai số cho phép (0 = phải đúng tuyệt đối)")
            @Min(value = 0, message = "Sai số không được âm") Integer numberTolerance,
            @Schema(description = "Đáp án chấp nhận bằng tiếng Anh (EN), nhiều đáp án cách nhau bằng dấu ; (không bắt buộc)")
            @Size(max = 2000) String referenceAnswerEn,
            @Schema(description = "Đáp án chấp nhận bằng tiếng Nhật (JA), nhiều đáp án cách nhau bằng dấu ; hoặc ； (không bắt buộc)")
            @Size(max = 2000) String referenceAnswerJa
    ) {
        public QuestionItem(QuestionType type, String content, List<AnswerItem> answers, String referenceAnswer) {
            this(type, content, answers, referenceAnswer, null);
        }

        public QuestionItem(QuestionType type, String content, List<AnswerItem> answers, String referenceAnswer,
                            String explanation) {
            this(type, content, answers, referenceAnswer, explanation, null, null, null, null, null, null);
        }

        public QuestionItem(QuestionType type, String content, List<AnswerItem> answers, String referenceAnswer,
                            String explanation, Integer numberMin, Integer numberMax,
                            Integer numberCorrect, Integer numberTolerance) {
            this(type, content, answers, referenceAnswer, explanation, numberMin, numberMax,
                    numberCorrect, numberTolerance, null, null);
        }
    }

    @Schema(description = "Cặp ảnh xưa và nay")
    public record ThenNowItem(
            @Schema(description = "Ảnh tư liệu") @Size(max = 1000) String thenImageUrl,
            @Schema(description = "Ảnh hiện tại, chụp cùng góc") @Size(max = 1000) String nowImageUrl,
            @Schema(description = "Thời điểm ảnh tư liệu, vd. \"1975\"") @Size(max = 50) String thenLabel,
            @Size(max = 500) String caption,
            @Schema(description = "Nguồn / bản quyền ảnh tư liệu (bắt buộc khi gửi duyệt)") @Size(max = 300) String credit
    ) {}

    @Schema(description = "Hiện vật")
    public record ArtifactItem(
            @Size(max = 200) String name,
            @Size(max = 1000) String imageUrl,
            @Size(max = 2000) String shortDescription,
            @Size(max = 1000) String videoUrl,
            VideoSource videoSource
    ) {}

    @Schema(description = "Trải nghiệm thực tế (1 hoạt động / điểm đến; ngân hàng 1–5 câu hỏi sau trải nghiệm)")
    public record ExperienceItem(
            @Size(max = 200) String activityName,
            @DecimalMin(value = "-90") @DecimalMax(value = "90") BigDecimal checkpointLatitude,
            @DecimalMin(value = "-180") @DecimalMax(value = "180") BigDecimal checkpointLongitude,
            @Schema(description = "Bán kính checkpoint (mét), mặc định 50")
            @Min(value = 10, message = "Bán kính tối thiểu 10m") @Max(value = 100, message = "Bán kính tối đa 100m") Integer radiusMeters,
            @Schema(description = "Thời gian trải nghiệm (giây), hết giờ thì hiện câu hỏi")
            @Min(value = 1, message = "Thời gian trải nghiệm phải lớn hơn 0") @Max(value = 86400) Integer durationSeconds,
            @Schema(description = "Mã QR xác nhận hoàn thành (JGE- + 16 ký tự hex). Gửi lại mã cũ để giữ QR đã in; để trống thì sinh mã mới")
            @Size(max = 40) String qrToken,
            @Schema(description = "Câu hỏi sau trải nghiệm (tương thích ngược — dùng questions khi có ngân hàng nhiều câu)")
            @Valid QuestionItem question,
            @Schema(description = "Ngân hàng câu hỏi sau trải nghiệm (1–5 câu; du khách nhận ngẫu nhiên 1 câu)")
            @Valid @Size(max = 5, message = "Ngân hàng câu hỏi trải nghiệm tối đa 5 câu") List<QuestionItem> questions
    ) {
        public ExperienceItem(String activityName, BigDecimal checkpointLatitude, BigDecimal checkpointLongitude,
                              Integer radiusMeters, Integer durationSeconds, String qrToken, QuestionItem question) {
            this(activityName, checkpointLatitude, checkpointLongitude, radiusMeters, durationSeconds, qrToken,
                    question, null);
        }

        public List<QuestionItem> resolvedQuestions() {
            if (questions != null && !questions.isEmpty()) return questions;
            return question == null ? List.of() : List.of(question);
        }
    }

    @Schema(description = "Mốc thời gian lịch sử")
    public record TimelineItem(
            @Size(max = 80) String period,
            @Size(max = 500) String event
    ) {}

    @Schema(description = "Thuật ngữ văn hóa & giải thích")
    public record GlossaryItem(
            @Size(max = 100) String term,
            @Size(max = 500) String meaning
    ) {}

    @Schema(description = "Một điểm đến của tour. Có id = cập nhật điểm đến đã có; không có id = thêm mới")
    public record StopItem(
            Long id,
            @Size(max = 200) String name,
            @Size(max = 2000) String shortDescription,
            @Size(max = 2000) String guestNote,
            @Size(max = 1000) String imageUrl,
            @Schema(description = "Video câu chuyện văn hóa (không bắt buộc)")
            @Size(max = 1000) String videoUrl,
            VideoSource videoSource,
            @Schema(description = "Nội dung văn hóa (câu chuyện) — chỉ mở cho khách sau khi check-in")
            @Size(max = 20000) String culturalContent,
            @Size(max = 20) List<@Size(max = 1000) String> culturalImages,
            @Valid @Size(max = 20) List<ArtifactItem> artifacts,
            @Schema(description = "Câu đố văn hóa (1–10 câu; nếu ≥ 3 câu, mỗi du khách nhận ngẫu nhiên 2 câu)")
            @Valid @Size(max = 10, message = "Câu đố văn hóa tối đa 10 câu") List<QuestionItem> quiz,
            @Schema(description = "Trải nghiệm thực tế (tối đa 1 hoạt động mỗi điểm đến)")
            @Valid @Size(max = 1, message = "Mỗi điểm đến tối đa 1 trải nghiệm thực tế") List<ExperienceItem> experiences,
            @Schema(description = "Vĩ độ vị trí check-in trạm (nên đặt tại cổng / lối vào chính)")
            @DecimalMin(value = "-90") @DecimalMax(value = "90") BigDecimal latitude,
            @Schema(description = "Kinh độ vị trí check-in trạm")
            @DecimalMin(value = "-180") @DecimalMax(value = "180") BigDecimal longitude,
            @Schema(description = "Bán kính check-in trạm (mét) do đối tác tự nhập, 50–500")
            @Min(value = 50, message = "Bán kính check-in tối thiểu 50m")
            @Max(value = 500, message = "Bán kính check-in tối đa 500m") Integer checkInRadiusMeters,
            @Schema(description = "Mã QR check-in trạm (JGS- + 16 ký tự hex). Gửi lại mã cũ để giữ QR đã in; để trống thì sinh mã mới")
            @Size(max = 40) String qrToken,
            @Schema(description = "Ảnh xưa và nay (không bắt buộc, tối đa 3 cặp)")
            @Valid @Size(max = 3, message = "Tối đa 3 cặp ảnh xưa và nay") List<ThenNowItem> thenNow,
            @Schema(description = "Điểm nhấn / Bạn có biết? (không bắt buộc)")
            @Size(max = 1000) String funFact,
            @Schema(description = "Dòng thời gian lịch sử (không bắt buộc, tối đa 10 mốc)")
            @Valid @Size(max = 10, message = "Tối đa 10 mốc thời gian") List<TimelineItem> timeline,
            @Schema(description = "Từ điển thuật ngữ văn hóa (không bắt buộc, tối đa 10 mục)")
            @Valid @Size(max = 10, message = "Tối đa 10 thuật ngữ") List<GlossaryItem> glossary
    ) {
        public StopItem(Long id, String name, String shortDescription, String guestNote, String imageUrl,
                        String videoUrl, VideoSource videoSource, String culturalContent, List<String> culturalImages,
                        List<ArtifactItem> artifacts, List<QuestionItem> quiz, List<ExperienceItem> experiences,
                        BigDecimal latitude, BigDecimal longitude, Integer checkInRadiusMeters, String qrToken) {
            this(id, name, shortDescription, guestNote, imageUrl, videoUrl, videoSource, culturalContent, culturalImages,
                    artifacts, quiz, experiences, latitude, longitude, checkInRadiusMeters, qrToken, null, null, null, null);
        }

        public StopItem(Long id, String name, String shortDescription, String guestNote, String imageUrl,
                        String videoUrl, VideoSource videoSource, String culturalContent, List<String> culturalImages,
                        List<ArtifactItem> artifacts, List<QuestionItem> quiz, List<ExperienceItem> experiences,
                        BigDecimal latitude, BigDecimal longitude, Integer checkInRadiusMeters, String qrToken,
                        List<ThenNowItem> thenNow) {
            this(id, name, shortDescription, guestNote, imageUrl, videoUrl, videoSource, culturalContent, culturalImages,
                    artifacts, quiz, experiences, latitude, longitude, checkInRadiusMeters, qrToken, thenNow, null, null, null);
        }
    }

    @Schema(description = "Bước 3 — Danh sách điểm đến theo thứ tự (thứ tự trong mảng = thứ tự kéo thả)")
    public record Stops(
            @NotNull(message = "Danh sách điểm đến không được để trống")
            @Valid @Size(max = 30, message = "Tối đa 30 điểm đến") List<StopItem> stops
    ) {}

    @Schema(description = "Lịch khởi hành — ngày mở bán + thông tin khởi hành dùng chung cho mọi ngày")
    public record Schedule(
            @NotNull(message = "Danh sách ngày không được để trống")
            @Size(max = 400, message = "Tối đa 400 ngày khởi hành") List<@NotNull LocalDate> departureDates,
            @Schema(description = "Giờ khởi hành (chữ tự do), ví dụ \"08:00 sáng\". null = giữ nguyên")
            @Size(max = 100, message = "Giờ khởi hành tối đa 100 ký tự") String departureTime,
            @Schema(description = "Địa điểm tập trung. null = giữ nguyên")
            @Size(max = 500, message = "Địa điểm tập trung tối đa 500 ký tự") String meetingPoint,
            @Schema(description = "Giờ đón và điểm đón (không bắt buộc). null = giữ nguyên")
            @Size(max = 1000, message = "Giờ đón tối đa 1000 ký tự") String pickupInfo,
            @Schema(description = "Phương tiện di chuyển (bắt buộc khi gửi duyệt). null = giữ nguyên")
            @Size(max = 300, message = "Phương tiện di chuyển tối đa 300 ký tự") String transportation
    ) {
        /** Chỉ có danh sách ngày — giữ nguyên thông tin khởi hành. */
        public Schedule(List<LocalDate> departureDates) {
            this(departureDates, null, null, null, null);
        }

        /** Constructor tương thích ngược (4 tham số cũ). */
        public Schedule(List<LocalDate> departureDates, String departureTime, String meetingPoint, String pickupInfo) {
            this(departureDates, departureTime, meetingPoint, pickupInfo, null);
        }
    }

    @Schema(description = "Bước 5 — Gửi duyệt")
    public record Submit(
            @Schema(description = "Cam kết quyền sử dụng hình ảnh, video, nội dung và nguồn lịch sử đáng tin cậy")
            Boolean contentRightsConfirmed
    ) {}
}
