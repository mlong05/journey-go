package com.journeygo.modules.booking.dto.request;

import com.journeygo.modules.tour.entity.GuestType;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Một hành khách được đề xuất thay thế trong lô yêu cầu đổi hành khách.
 *
 * <p>⚠️ {@code guestType} do CLIENT gửi lên chỉ để tham khảo — SERVER luôn TÍNH LẠI
 * từ {@code birthDate} qua {@code GuestAgeResolver} (quyết định Q3) để chống gian lận
 * (client tự khai là trẻ em để giảm giá).
 */
@Schema(description = "Một hành khách bị thay trong lô yêu cầu đổi hành khách")
public record PassengerChangeItemRequest(

        @Schema(description = "ID hành khách cũ cần thay", example = "42")
        @NotNull(message = "Hành khách cần thay không được để trống")
        Long passengerId,

        @Schema(description = "Họ và tên hành khách mới", example = "Nguyễn Văn F")
        @NotBlank(message = "Họ tên hành khách mới không được để trống")
        @Size(max = 120, message = "Họ tên không được vượt quá 120 ký tự")
        String fullName,

        @Schema(description = "Ngày sinh hành khách mới", example = "1995-05-20")
        @NotNull(message = "Ngày sinh không được để trống")
        @Past(message = "Ngày sinh phải nằm trong quá khứ")
        LocalDate birthDate,

        @Schema(description = "Giới tính: MALE | FEMALE | OTHER", example = "MALE")
        @NotBlank(message = "Giới tính không được để trống")
        @Pattern(regexp = "MALE|FEMALE|OTHER", message = "Giới tính không hợp lệ")
        String gender,

        @Schema(description = "Email hành khách mới (bắt buộc nếu là người lớn)")
        @Pattern(regexp = "^$|^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$",
                message = "Email không hợp lệ")
        String email,

        @Schema(description = "Loại khách mong muốn — server sẽ tự tính lại từ ngày sinh",
                example = "ADULT")
        GuestType guestType,

        @Schema(description = "Số CCCD / Hộ chiếu hành khách mới (chỉ áp dụng và bắt buộc nếu là Người lớn)",
                example = "079195001234")
        @Size(max = 30, message = "Số CCCD / Hộ chiếu không được vượt quá 30 ký tự")
        String identityNumber
) {
    public PassengerChangeItemRequest(Long passengerId, String fullName, LocalDate birthDate,
                                      String gender, String email, GuestType guestType) {
        this(passengerId, fullName, birthDate, gender, email, guestType, null);
    }
}
