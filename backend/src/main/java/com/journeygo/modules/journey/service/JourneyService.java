package com.journeygo.modules.journey.service;

import com.journeygo.modules.achievement.event.DestinationCheckedInEvent;
import com.journeygo.modules.achievement.event.TaskCompletedEvent;
import com.journeygo.modules.achievement.event.TourCompletedEvent;
import com.journeygo.modules.booking.service.BookingService;
import org.springframework.context.ApplicationEventPublisher;
import com.journeygo.modules.experience.entity.enums.CheckInVerificationMethod;
import com.journeygo.modules.experience.exception.BusinessException;
import com.journeygo.modules.experience.exception.ResourceNotFoundException;
import com.journeygo.modules.experience.util.GeoUtils;
import com.journeygo.modules.gamification.entity.UserBadge;
import com.journeygo.modules.gamification.entity.enums.PointTransactionType;
import com.journeygo.modules.gamification.service.GamificationService;
import com.journeygo.modules.journey.dto.*;
import com.journeygo.modules.journey.entity.Journey;
import com.journeygo.modules.journey.entity.JourneyDestinationProgress;
import com.journeygo.modules.journey.entity.JourneyTaskProgress;
import com.journeygo.modules.journey.entity.enums.DestinationProgressStatus;
import com.journeygo.modules.journey.entity.enums.JourneyStatus;
import com.journeygo.modules.journey.entity.enums.TaskProgressStatus;
import com.journeygo.modules.journey.provider.TourInfo;
import com.journeygo.modules.journey.provider.TourInfoProvider;
import com.journeygo.modules.journey.repository.JourneyDestinationProgressRepository;
import com.journeygo.modules.journey.repository.JourneyRepository;
import com.journeygo.modules.journey.repository.JourneyTaskProgressRepository;
import com.journeygo.modules.tour.dto.StopCultureResponse;
import com.journeygo.modules.tour.service.TextAnswerMatcher;
import com.journeygo.modules.tour.service.TourService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class JourneyService {

    private final JourneyRepository journeyRepository;
    private final JourneyDestinationProgressRepository destinationProgressRepository;
    private final JourneyTaskProgressRepository taskProgressRepository;
    private final TourInfoProvider tourInfoProvider;
    private final GamificationService gamificationService;
    private final BookingService bookingService;
    private final TourService tourService;
    private final ApplicationEventPublisher eventPublisher;

    /**
     * CHỈ DÙNG KHI DEV: bỏ kiểm tra khoảng cách GPS (check-in trạm, mở câu hỏi theo vị trí) để thử hành trình
     * ở nhà. Mã QR vẫn bắt buộc ở nơi cần QR. Bật bằng JOURNEY_SKIP_LOCATION_CHECK=true.
     */
    @org.springframework.beans.factory.annotation.Value("${app.journey.skip-location-check:false}")
    private boolean skipLocationCheck;

    // ── JOURNEY LIFECYCLE ────────────────────────────────────────────────────────

    @Transactional
    public JourneyResponse startJourney(Long userId, StartJourneyRequest request) {
        // ⚠️ `bookingId` là BẮT BUỘC (đã ràng buộc ở DTO): hành trình chỉ mở được từ một đơn
        // đặt tour đã thanh toán. Trước đây để trống ⇒ `assertJourneyAllowed` không chạy
        // ⇒ du khách mở được hành trình của tour mình chưa mua.
        //
        // Mỗi đơn đặt tour chỉ có một hành trình: đã bắt đầu (đang đi / đi xong) thì mở lại hành trình cũ,
        // không tạo mới để check-in lại.
        var byBooking = journeyRepository.findFirstByUserIdAndBookingIdOrderByCreatedAtDesc(userId, request.bookingId());

        // Chỉ người đặt / hành khách đã liên kết, đơn đã thanh toán, từ ngày khởi hành trở đi.
        // Hạn "chỉ bắt đầu trong thời gian tour" chỉ áp dụng khi tạo hành trình MỚI ⇒ ai đã bắt đầu
        // trong hạn vẫn vào tiếp / xem lại được sau khi tour kết thúc.
        var booking = bookingService.assertJourneyAllowed(request.bookingId(), userId, byBooking.isEmpty());

        // tourId phải khớp tour của đơn — không cho mở hành trình của tour khác bằng vé của tour này.
        Long bookingTourId = booking.getTour() != null ? booking.getTour().getTourId() : null;
        if (bookingTourId != null && !bookingTourId.equals(request.tourId())) {
            throw new BusinessException("BOOKING-TOUR-MISMATCH",
                    "Đơn đặt tour không thuộc tour này — không thể bắt đầu hành trình");
        }

        if (byBooking.isPresent()) {
            log.info("Du khách {} mở lại hành trình của đơn {} (journeyId={}, status={})",
                    userId, request.bookingId(), byBooking.get().getId(), byBooking.get().getStatus());
            return JourneyResponse.fromEntity(byBooking.get());
        }

        // ⚠️ BUG-BIZ-04: fallback PHẢI theo `bookingId`, KHÔNG theo `tourId`.
        // Nếu tìm theo `tourId`, du khách đã check-in điểm đầu của tour "Phố cổ Hội An"
        // (Booking #101) mà mua lại cùng tour đó (Booking #205) ⇒ hệ thống trả về hành
        // trình CŨ của Booking #101 ⇒ check-in bị ghi nhầm vào hành trình cũ thay vì tạo
        // hành trình mới cho Booking #205.
        var existingActive = journeyRepository.findFirstByUserIdAndBookingIdAndStatusInOrderByCreatedAtDesc(
                userId, request.bookingId(), List.of(JourneyStatus.NOT_STARTED, JourneyStatus.IN_PROGRESS)
        );

        if (existingActive.isPresent()) {
            log.info("Du khách {} tiếp tục hành trình đang diễn ra (journeyId={})", userId, existingActive.get().getId());
            return JourneyResponse.fromEntity(existingActive.get());
        }

        TourInfo tourInfo = tourInfoProvider.getTourInfo(request.tourId());
        if (tourInfo == null || tourInfo.destinations() == null || tourInfo.destinations().isEmpty()) {
            throw new BusinessException("TOUR-EMPTY", "Tour không có điểm đến khả dụng để khởi hành");
        }

        Journey journey = Journey.builder()
                .userId(userId)
                .bookingId(request.bookingId())
                .tourId(request.tourId())
                .tourName(tourInfo.tourName())
                .status(JourneyStatus.IN_PROGRESS)
                .startedAt(Instant.now())
                .currentDestinationOrder(1)
                .totalDestinations(tourInfo.destinations().size())
                .build();

        for (TourInfo.TourDestinationInfo dInfo : tourInfo.destinations()) {
            JourneyDestinationProgress destProgress = JourneyDestinationProgress.builder()
                    .destinationId(dInfo.destinationId())
                    .destinationName(dInfo.destinationName())
                    .orderIndex(dInfo.orderIndex())
                    .experienceId(dInfo.experienceId())
                    .status(dInfo.orderIndex() == 1 ? DestinationProgressStatus.IN_PROGRESS : DestinationProgressStatus.NOT_STARTED)
                    .totalTasks(dInfo.tasks() != null ? dInfo.tasks().size() : 0)
                    .tasksCompleted(0)
                    .build();

            if (dInfo.tasks() != null) {
                for (TourInfo.TourTaskInfo tInfo : dInfo.tasks()) {
                    JourneyTaskProgress taskProgress = JourneyTaskProgress.builder()
                            .taskId(tInfo.taskId())
                            .taskName(tInfo.taskName())
                            .taskType(tInfo.taskType())
                            .orderIndex(tInfo.orderIndex())
                            .status(TaskProgressStatus.NOT_STARTED)
                            .pointsEarned(0)
                            .attempts(0)
                            .build();

                    destProgress.addTask(taskProgress);
                }
            }

            journey.addDestination(destProgress);
        }

        Journey saved = journeyRepository.save(journey);
        log.info("Du khách {} bắt đầu hành trình mới: journeyId={}, tourId={}", userId, saved.getId(), request.tourId());
        return JourneyResponse.fromEntity(saved);
    }

    @Transactional(readOnly = true)
    public List<JourneyResponse> getMyJourneys(Long userId, JourneyStatus status) {
        List<Journey> list = (status != null)
                ? journeyRepository.findByUserIdAndStatus(userId, status)
                : journeyRepository.findByUserIdOrderByCreatedAtDesc(userId);
        return list.stream().map(JourneyResponse::fromEntity).toList();
    }

    @Transactional(readOnly = true)
    public JourneyResponse getJourneyDetail(Long journeyId, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);
        return withAttemptLimits(JourneyResponse.fromEntity(journey), journey);
    }

    /**
     * Thêm maxAttempts / attemptsRemaining cho từng nhiệm vụ để app hiện "Chưa đạt · còn 2 lượt";
     * câu đố trả lời từng câu thêm totalQuestions để app hiện tiến độ làm dở "2/3 câu".
     */
    private JourneyResponse withAttemptLimits(JourneyResponse response, Journey journey) {
        if (response.destinations() == null || response.destinations().isEmpty()) return response;
        TourInfo tourInfo;
        try {
            tourInfo = tourInfoProvider.getTourInfo(journey.getTourId());
        } catch (RuntimeException e) {
            log.warn("Không lấy được thông tin tour {} để tính số lượt: {}", journey.getTourId(), e.getMessage());
            return response;
        }
        if (tourInfo == null || tourInfo.destinations() == null) return response;
        Map<Long, Integer> maxByTask = new HashMap<>();
        Map<Long, Integer> perQuestionTotal = new HashMap<>();
        for (TourInfo.TourDestinationInfo d : tourInfo.destinations()) {
            if (d.tasks() == null) continue;
            for (TourInfo.TourTaskInfo t : d.tasks()) {
                maxByTask.put(t.taskId(), t.maxAttempts() != null ? t.maxAttempts() : 3);
                if (t.perQuestionPoints() && !t.requiresLocation()) {
                    perQuestionTotal.put(t.taskId(), t.questions() == null ? 0 : t.questions().size());
                }
            }
        }
        List<JourneyDestinationProgressResponse> dests = response.destinations().stream()
                .map(d -> d.tasks() == null ? d : d.toBuilder().tasks(d.tasks().stream().map(t -> {
                    Integer max = maxByTask.get(t.taskId());
                    if (max == null) return t;
                    int used = t.attempts() != null ? t.attempts() : 0;
                    var b = t.toBuilder().maxAttempts(max).attemptsRemaining(Math.max(0, max - used));
                    Integer total = perQuestionTotal.get(t.taskId());
                    if (total != null) b.totalQuestions(total);
                    return b.build();
                }).toList()).build())
                .toList();
        return response.toBuilder().destinations(dests).build();
    }

    /**
     * Nội dung văn hoá của điểm dừng: chỉ mở khi du khách đã check-in tại điểm đó trong hành trình của mình.
     */
    @Transactional(readOnly = true)
    public StopCultureResponse getDestinationCulture(Long journeyId, Long destinationId, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);
        JourneyDestinationProgress destProgress = destinationProgressRepository
                .findByJourneyIdAndDestinationId(journeyId, destinationId)
                .orElseThrow(() -> new ResourceNotFoundException("JourneyDestinationProgress", destinationId));
        if (!destProgress.isCheckedIn()) {
            throw new BusinessException("CULTURE-LOCKED",
                    "Hãy check-in tại " + destProgress.getDestinationName() + " để mở khóa nội dung văn hóa");
        }
        return tourService.getStopCulture(journey.getTourId(), destinationId);
    }

    /**
     * Bản đồ checkpoint của trạm: vùng check-in và vị trí các hoạt động thực địa (theo thứ tự nhiệm vụ),
     * kèm trạng thái của du khách. Chỉ mở sau khi check-in trạm — giống nhiệm vụ.
     */
    @Transactional(readOnly = true)
    public StopCheckpointsResponse getStopCheckpoints(Long journeyId, Long destinationId, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);
        JourneyDestinationProgress destProgress = destinationProgressRepository
                .findByJourneyIdAndDestinationId(journeyId, destinationId)
                .orElseThrow(() -> new ResourceNotFoundException("JourneyDestinationProgress", destinationId));
        if (!destProgress.isCheckedIn()) {
            throw new BusinessException("DEST-NOT-CHECKED-IN",
                    "Bạn cần check-in tại " + destProgress.getDestinationName() + " trước khi xem bản đồ trải nghiệm");
        }

        TourInfo tourInfo = tourInfoProvider.getTourInfo(journey.getTourId());
        TourInfo.TourDestinationInfo destInfo = tourInfo.destinations().stream()
                .filter(d -> d.destinationId().equals(destinationId))
                .findFirst()
                .orElseThrow(() -> new BusinessException("DEST-NOT-IN-TOUR", "Điểm đến không nằm trong hành trình Tour này"));

        Map<Long, TaskProgressStatus> statusByTask = new HashMap<>();
        destProgress.getTasks().forEach(t -> statusByTask.put(t.getTaskId(), t.getStatus()));

        List<StopCheckpointsResponse.Checkpoint> checkpoints = new ArrayList<>();
        for (TourInfo.TourTaskInfo task : destInfo.tasks()) {
            if (!task.requiresLocation() || task.questions() == null) continue;
            // Vị trí của hoạt động nằm ở câu hỏi gắn trạm (tour 6 bước: câu hỏi sau trải nghiệm).
            task.questions().stream()
                    .filter(q -> q.stationLatitude() != null && q.stationLongitude() != null)
                    .findFirst()
                    .ifPresent(q -> checkpoints.add(new StopCheckpointsResponse.Checkpoint(
                            task.taskId(), task.taskName(), task.orderIndex(),
                            q.stationLatitude(), q.stationLongitude(), q.stationRadiusMeters(),
                            statusByTask.getOrDefault(task.taskId(), TaskProgressStatus.NOT_STARTED))));
        }
        checkpoints.sort(Comparator.comparing(StopCheckpointsResponse.Checkpoint::orderIndex,
                Comparator.nullsLast(Comparator.naturalOrder())));

        return new StopCheckpointsResponse(destinationId, destInfo.destinationName(),
                destInfo.latitude(), destInfo.longitude(), destInfo.radiusMeters(), checkpoints);
    }

    // ── CHECK-IN LOGIC ──────────────────────────────────────────────────────────

    @Transactional
    public CheckInResultResponse checkInDestination(Long journeyId, Long destinationId, CheckInJourneyRequest request, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);

        JourneyDestinationProgress destProgress = destinationProgressRepository
                .findByJourneyIdAndDestinationId(journeyId, destinationId)
                .orElseThrow(() -> new ResourceNotFoundException("JourneyDestinationProgress", destinationId));

        // Đã check-in (kể cả khi hành trình đã hoàn thành): không check-in lại, chỉ báo cho du khách.
        // Không cấp lại huy hiệu (badgeAwarded = false) để app không hiện màn mở khóa lần nữa.
        if (destProgress.isCheckedIn()) {
            log.info("Destination {} trong Journey {} đã check-in trước đó", destinationId, journeyId);
            return CheckInResultResponse.builder()
                    .journeyId(journeyId)
                    .destinationId(destinationId)
                    .success(true)
                    .alreadyCheckedIn(true)
                    .message(journey.getStatus() == JourneyStatus.COMPLETED
                            ? "Bạn đã check-in điểm đến này và hoàn thành hành trình rồi"
                            : "Bạn đã check-in điểm đến này rồi")
                    .checkedInAt(destProgress.getCheckedInAt())
                    .badgeId(destProgress.getBadgeId())
                    .build();
        }

        if (journey.getStatus() == JourneyStatus.COMPLETED) {
            throw new BusinessException("JOURNEY-COMPLETED", "Bạn đã hoàn thành hành trình này, không cần check-in thêm");
        }
        if (journey.getStatus() != JourneyStatus.IN_PROGRESS) {
            throw new BusinessException("JOURNEY-NOT-ACTIVE", "Hành trình hiện không ở trạng thái hoạt động");
        }

        Integer distanceMeters = null;
        // Du khách phải có mặt tại điểm đến mới check-in (mở khoá trải nghiệm): GPS trong bán kính
        // HOẶC quét đúng mã QR dán tại cổng. Không còn "check-in thẳng" khi điểm dừng thiếu toạ độ.
        //
        // ⚠️ Chỉ GPS và QR được phép xác thực. MANUAL (đối tác/admin tự xác nhận) và BEACON
        // (chưa có hạ tầng) là các đường vòng: nếu để lọt, du khách check-in ở bất kỳ đâu.
        CheckInVerificationMethod method = request.verificationMethod();
        if (method != CheckInVerificationMethod.GPS && method != CheckInVerificationMethod.QR) {
            throw new BusinessException("CHECKIN-METHOD-NOT-ALLOWED",
                    "Phương thức xác thực không hợp lệ — chỉ chấp nhận GPS hoặc quét mã QR");
        }

        // ⚠️ Thứ tự điểm đến: không cho quay ngược lại trạm cũ đã đóng (destOrder < currentOrder)
        // hoặc trạm đã bị SKIPPED. Cho phép check-in vượt lên trạm kế tiếp (destOrder > currentOrder):
        // chỉ sau khi GPS/QR của trạm mới hợp lệ, hệ thống mới tự động chốt các trạm & nhiệm vụ
        // chưa hoàn thành phía trước thành SKIPPED (0 điểm).
        if (destProgress.getStatus() == DestinationProgressStatus.SKIPPED) {
            throw new BusinessException("DEST-ALREADY-SKIPPED",
                    "Điểm đến này đã bị đóng trước đó, không thể check-in lại");
        }
        int currentOrder = journey.getCurrentDestinationOrder() != null ? journey.getCurrentDestinationOrder() : 1;
        int destOrder = destProgress.getOrderIndex() != null ? destProgress.getOrderIndex() : 1;
        if (destOrder < currentOrder) {
            throw new BusinessException("DEST-OUT-OF-ORDER",
                    "Điểm đến này đã qua, bạn không thể quay lại check-in");
        }

        TourInfo tourInfo = tourInfoProvider.getTourInfo(journey.getTourId());
        if (tourInfo == null || tourInfo.destinations() == null) {
            throw new BusinessException("TOUR-EMPTY", "Tour không có điểm đến khả dụng để check-in");
        }
        TourInfo.TourDestinationInfo currentDestInfo = tourInfo.destinations().stream()
                .filter(d -> d.destinationId().equals(destinationId))
                .findFirst()
                .orElseThrow(() -> new BusinessException("DEST-NOT-IN-TOUR", "Điểm đến không nằm trong hành trình Tour này"));

        if (method == CheckInVerificationMethod.GPS && skipLocationCheck) {
            log.warn("[DEV] Bỏ kiểm tra GPS khi check-in: journey={}, dest={}", journeyId, destinationId);
        } else if (method == CheckInVerificationMethod.GPS) {
            if (request.latitude() == null || request.longitude() == null) {
                throw new BusinessException("GPS-MISSING", "Vui lòng bật định vị GPS để xác thực vị trí");
            }
            if (currentDestInfo.latitude() == null || currentDestInfo.longitude() == null) {
                throw new BusinessException("DEST-COORDINATES-MISSING", "Điểm đến chưa được cấu hình tọa độ GPS");
            }

            BigDecimal dist = GeoUtils.haversineMeters(
                    request.latitude(), request.longitude(),
                    currentDestInfo.latitude(), currentDestInfo.longitude()
            );
            distanceMeters = dist.intValue();

            int allowedRadius = currentDestInfo.radiusMeters() != null ? currentDestInfo.radiusMeters() : 100;
            if (distanceMeters > allowedRadius) {
                throw new BusinessException("GPS-OUT-OF-RANGE",
                        String.format("Bạn đang cách điểm đến %d mét (bán kính cho phép %d mét). Vui lòng đến gần hơn để check-in",
                                distanceMeters, allowedRadius));
            }
        } else if (method == CheckInVerificationMethod.QR) {
            if (request.qrValue() == null || request.qrValue().isBlank()) {
                throw new BusinessException("QR-MISSING", "Vui lòng quét mã QR hợp lệ tại điểm đến");
            }
            if (currentDestInfo.qrToken() == null) {
                throw new BusinessException("QR-NOT-CONFIGURED", "Điểm đến này chưa có mã QR, vui lòng check-in bằng GPS");
            }
            if (!request.qrValue().trim().equalsIgnoreCase(currentDestInfo.qrToken())) {
                throw new BusinessException("QR-INVALID", "Mã QR không khớp với điểm đến này");
            }
        }

        // GPS / QR của điểm đến mới đã hợp lệ ⇒ nếu khách check-in vượt trạm (destOrder > currentOrder),
        // tự động chốt các trạm trước đó và đánh dấu nhiệm vụ chưa làm thành SKIPPED (0 điểm).
        int skippedDestinationCount = 0;
        int skippedTaskCount = 0;
        if (destOrder > currentOrder) {
            Instant now = Instant.now();
            for (JourneyDestinationProgress prev : journey.getDestinations()) {
                int prevOrder = prev.getOrderIndex() != null ? prev.getOrderIndex() : 0;
                if (prevOrder >= destOrder) continue;
                if (prev.getStatus() == DestinationProgressStatus.COMPLETED
                        || prev.getStatus() == DestinationProgressStatus.SKIPPED) {
                    continue;
                }
                skippedTaskCount += closeUnfinishedTasks(prev, now);
                prev.setStatus(DestinationProgressStatus.SKIPPED);
                if (prev.getCompletedAt() == null) prev.setCompletedAt(now);
                destinationProgressRepository.save(prev);
                skippedDestinationCount++;
            }
            journey.setCurrentDestinationOrder(destOrder);
            log.info("Check-in vượt trạm: user={}, journey={}, {} -> {} (đóng {} trạm, {} nhiệm vụ chưa làm)",
                    userId, journeyId, currentOrder, destOrder, skippedDestinationCount, skippedTaskCount);
        }

        destProgress.setCheckedIn(true);
        destProgress.setCheckedInAt(Instant.now());
        destProgress.setStatus(DestinationProgressStatus.IN_PROGRESS);
        syncMissingTasks(destProgress, currentDestInfo);

        // Huy hiệu check-in gắn với điểm đến chung; điểm dừng riêng của tour 5 bước chưa có huy hiệu.
        UserBadge awardedBadge = tourInfo.wizard() ? null : gamificationService.awardCheckInBadge(
                userId, destinationId, destProgress.getDestinationName(), journeyId
        );

        if (awardedBadge != null) {
            destProgress.setBadgeAwarded(true);
            destProgress.setBadgeId(awardedBadge.getBadge().getId());
        }

        destinationProgressRepository.save(destProgress);
        if (eventPublisher != null) {
            boolean isEarlyBird = java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh"))
                    .getHour() < 6;
            boolean hasSpecialExp = currentDestInfo.tasks() != null && !currentDestInfo.tasks().isEmpty();
            eventPublisher.publishEvent(new DestinationCheckedInEvent(
                    userId,
                    destinationId,
                    journeyId,
                    destProgress.getCheckedInAt(),
                    isEarlyBird,
                    hasSpecialExp
            ));
        }
        finishDestinationIfDone(journey, destProgress, userId);
        journeyRepository.save(journey);
        log.info("Check-in thành công: user={}, journey={}, dest={}", userId, journeyId, destinationId);

        return CheckInResultResponse.builder()
                .journeyId(journeyId)
                .destinationId(destinationId)
                .success(true)
                .message(awardedBadge != null
                        ? "Check-in thành công! Bạn đã mở khóa nội dung văn hóa và nhận huy hiệu di sản"
                        : "Check-in thành công! Bạn đã mở khóa nội dung văn hóa")
                .distanceMeters(distanceMeters)
                .badgeAwarded(awardedBadge != null)
                .badgeId(awardedBadge != null ? awardedBadge.getBadge().getId() : null)
                .badgeName(awardedBadge != null ? awardedBadge.getBadge().getName() : null)
                .badgeIconUrl(awardedBadge != null ? awardedBadge.getBadge().getIconUrl() : null)
                .checkedInAt(destProgress.getCheckedInAt())
                .skippedDestinationCount(skippedDestinationCount)
                .skippedTaskCount(skippedTaskCount)
                .build();
    }

    // ── NHIỆM VỤ: CÂU HỎI VÀ NỘP BÀI ───────────────────────────────────────────────
    //
    // Điểm thưởng thuộc về NHIỆM VỤ: làm đúng hết câu hỏi thì nhận trọn điểm nhiệm vụ (một lần);
    // chưa đúng hết thì không có điểm và phải làm lại cả nhiệm vụ. maxAttempts đếm theo số lần làm nhiệm vụ.
    //
    // Có hai kiểu nhiệm vụ:
    //  - Thường (QUIZ...): nộp bài của cả nhiệm vụ trong một lần.
    //  - Tương tác ngoài thực tế (requiresLocation): MỖI CÂU HỎI gắn với một địa điểm. Du khách đi lần lượt
    //    từng địa điểm theo thứ tự câu hỏi, check-in (GPS hoặc QR) rồi trả lời câu đó; đúng thì tới địa điểm
    //    kế tiếp; sai một câu thì lần làm đó thất bại và phải làm lại từ câu đầu.

    @Transactional(readOnly = true)
    public PuzzleClueResponse getPuzzleClue(Long journeyId, Long taskId, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);
        JourneyTaskProgress taskProgress = findTaskProgress(journeyId, taskId);

        if (!taskProgress.getDestinationProgress().isCheckedIn()) {
            throw new BusinessException("DEST-NOT-CHECKED-IN", "Bạn cần check-in tại điểm đến trước khi nhận gợi ý giải đố");
        }

        TourInfo.TourTaskInfo task = findTaskInfo(journey, taskId);
        TourInfo.QuestionInfo current = task != null ? currentQuestion(task, taskProgress) : null;
        String clue = task != null && task.clue() != null && !task.clue().isBlank()
                ? task.clue()
                : "Hãy quan sát kỹ hiện trường xung quanh địa điểm để tìm câu trả lời";

        return PuzzleClueResponse.builder()
                .taskId(taskId)
                .taskName(taskProgress.getTaskName())
                .taskType(taskProgress.getTaskType())
                .clue(clue)
                .targetLatitude(current != null ? current.stationLatitude() : null)
                .targetLongitude(current != null ? current.stationLongitude() : null)
                .targetRadiusMeters(current != null && current.stationRadiusMeters() != null ? current.stationRadiusMeters() : 50)
                .hint(null)
                .attempts(taskProgress.getAttempts())
                .completed(taskProgress.getStatus() == TaskProgressStatus.COMPLETED)
                .build();
    }

    /**
     * Xem câu hỏi. Nhiệm vụ thường trả mọi câu hỏi. Nhiệm vụ tương tác ngoài thực tế chỉ trả CÂU HIỆN TẠI và
     * chỉ khi du khách đã tới địa điểm của câu đó (latitude/longitude trong bán kính, hoặc qrValue đúng);
     * chưa tới nơi thì trả thông tin địa điểm kế tiếp để dẫn đường.
     */
    @Transactional
    public TaskQuestionsResponse getTaskQuestions(Long journeyId, Long taskId, Long userId,
                                                  BigDecimal latitude, BigDecimal longitude, String qrValue) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);
        JourneyTaskProgress taskProgress = findTaskProgress(journeyId, taskId);

        if (!taskProgress.getDestinationProgress().isCheckedIn()) {
            throw new BusinessException("DEST-NOT-CHECKED-IN", "Bạn cần check-in tại điểm đến trước khi xem nhiệm vụ");
        }

        TourInfo.TourTaskInfo task = requireTaskInfo(journey, taskId);
        List<TourInfo.QuestionInfo> assigned = resolveAssignedQuestions(taskProgress, task, true);
        int max = task.maxAttempts() != null ? task.maxAttempts() : 3;
        int total = assigned.size();
        boolean finished = taskProgress.getStatus() == TaskProgressStatus.COMPLETED
                || taskProgress.getStatus() == TaskProgressStatus.FAILED
                || taskProgress.getStatus() == TaskProgressStatus.SKIPPED
                || taskProgress.getDestinationProgress().getStatus() == DestinationProgressStatus.SKIPPED;

        TaskQuestionsResponse.TaskQuestionsResponseBuilder base = TaskQuestionsResponse.builder()
                .taskId(taskId)
                .taskName(task.taskName())
                .taskType(task.taskType())
                .description(task.clue())
                .pointsReward(task.points())
                .maxAttempts(max)
                .attempts(taskProgress.getAttempts())
                .attemptsRemaining(Math.max(0, max - taskProgress.getAttempts()))
                .status(taskProgress.getStatus())
                .requiresLocation(task.requiresLocation())
                .sequential(task.requiresLocation())
                .durationSeconds(task.durationSeconds())
                .qrRequired(task.qrRequired())
                .perQuestionPoints(task.perQuestionPoints())
                .totalQuestions(total);

        if (!task.requiresLocation()) {
            List<TaskQuestionsResponse.Question> questions = finished ? null : assigned.stream()
                    .map(q -> toTouristQuestion(q, journeyId)).toList();
            // Câu đố trả lời từng câu: questionIndex = câu đang làm dở (mở lại thì làm tiếp, không làm lại từ đầu)
            int resumeAt = task.perQuestionPoints() && taskProgress.getCurrentQuestionIndex() != null
                    ? Math.min(taskProgress.getCurrentQuestionIndex(), total) : 0;
            // Đang làm dở (đã trả lời ≥ 1 câu, chưa xong) ⇒ kèm số câu đúng + điểm tạm để app hiện tiến độ
            if (task.perQuestionPoints() && !finished && resumeAt > 0) {
                base.correctCount(taskProgress.getCorrectCount() == null ? 0 : taskProgress.getCorrectCount())
                        .pointsSoFar(taskProgress.getPartialPoints() == null ? 0 : taskProgress.getPartialPoints());
            }
            return base.unlocked(!finished).questionIndex(resumeAt).questions(questions).build();
        }

        // Nhiệm vụ tương tác ngoài thực tế: từng câu một, theo từng địa điểm
        int index = Math.min(taskProgress.getCurrentQuestionIndex(), Math.max(total - 1, 0));
        base.questionIndex(finished ? total : index);
        base.stations(toStationList(assigned, finished ? total : index));
        if (finished || total == 0) {
            return base.unlocked(!finished).questions(finished ? null : List.of()).build();
        }

        TourInfo.QuestionInfo current = assigned.get(index);
        LocationCheck location = checkLocation(task, current, latitude, longitude, qrValue);
        return base
                .unlocked(location.unlocked())
                .distanceMeters(location.distanceMeters())
                .station(toStation(current))
                .questions(location.unlocked() ? List.of(toTouristQuestion(current, journeyId)) : null)
                .build();
    }

    @Transactional
    public JourneyTaskProgressResponse submitTask(Long journeyId, Long taskId, SubmitTaskRequest request, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);

        JourneyTaskProgress taskProgress = findTaskProgress(journeyId, taskId);
        JourneyDestinationProgress destProgress = taskProgress.getDestinationProgress();
        if (!destProgress.isCheckedIn()) {
            throw new BusinessException("DEST-NOT-CHECKED-IN", "Bạn cần check-in tại điểm đến trước khi làm nhiệm vụ");
        }

        if (taskProgress.getStatus() == TaskProgressStatus.COMPLETED) {
            log.info("Task {} đã hoàn thành trước đó (idempotent)", taskId);
            return JourneyTaskProgressResponse.fromEntity(taskProgress);
        }
        if (taskProgress.getStatus() == TaskProgressStatus.FAILED) {
            throw new BusinessException("TASK-ATTEMPTS-EXHAUSTED", "Bạn đã hết số lần làm nhiệm vụ này");
        }
        if (taskProgress.getStatus() == TaskProgressStatus.SKIPPED
                || destProgress.getStatus() == DestinationProgressStatus.SKIPPED) {
            throw new BusinessException("TASK-SKIPPED", "Nhiệm vụ này đã đóng vì bạn đã chuyển sang điểm tiếp theo");
        }

        if (journey.getStatus() != JourneyStatus.IN_PROGRESS) {
            throw new BusinessException("JOURNEY-NOT-ACTIVE", "Hành trình hiện không ở trạng thái hoạt động");
        }

        TourInfo.TourTaskInfo task = requireTaskInfo(journey, taskId);
        List<TourInfo.QuestionInfo> assigned = resolveAssignedQuestions(taskProgress, task, true);
        int max = task.maxAttempts() != null ? task.maxAttempts() : 3;
        int total = assigned.size();

        if (taskProgress.getStartedAt() == null) taskProgress.setStartedAt(Instant.now());
        taskProgress.setStatus(TaskProgressStatus.IN_PROGRESS);
        taskProgress.setUserAnswer(describeSubmission(request));

        int correctCount;
        Boolean lastAnswerCorrect;
        int questionIndex;
        List<TourInfo.QuestionInfo> reviewed = List.of();

        if (task.requiresLocation() && total > 0) {
            // ── Từng câu theo từng địa điểm ──
            int index = taskProgress.getCurrentQuestionIndex();
            if (index >= total) index = 0;
            TourInfo.QuestionInfo current = assigned.get(index);

            SubmitTaskRequest.QuestionAnswer given = findAnswerFor(request, current.questionId());
            if (given == null) {
                throw new BusinessException("ANSWER-MISSING", "Vui lòng trả lời câu hỏi hiện tại của nhiệm vụ");
            }
            LocationCheck location = checkLocation(task, current, request.latitude(), request.longitude(), request.qrValue());
            if (!location.unlocked()) {
                throw new BusinessException(location.failureCode(), location.failureMessage());
            }

            if (isAnswerCorrect(current, given)) {
                reviewed = List.of(current); // đúng rồi: xem giải thích của câu này không lộ gì
                lastAnswerCorrect = true;
                questionIndex = index + 1;
                correctCount = questionIndex;
                taskProgress.setCurrentQuestionIndex(questionIndex);
                taskProgress.setIsCorrect(null);
                if (questionIndex >= total) {
                    taskProgress.setIsCorrect(true);
                    completeTask(task, taskProgress, destProgress, userId, journeyId);
                }
            } else {
                // Sai một câu: lần làm này thất bại, làm lại cả nhiệm vụ từ câu đầu
                lastAnswerCorrect = false;
                correctCount = index;
                questionIndex = 0;
                taskProgress.setCurrentQuestionIndex(0);
                taskProgress.setIsCorrect(false);
                registerFailedAttempt(taskProgress, max, userId, taskId, journeyId);
                if (taskProgress.getStatus() == TaskProgressStatus.FAILED) reviewed = List.of(current);
            }
        } else if (task.perQuestionPoints()) {
            // ── Câu đố tour 5 bước: nộp một lần, đúng câu nào cộng điểm câu đó ──
            GradeResult grade = gradeQuestions(assigned, request.answers());
            correctCount = grade.correct();
            questionIndex = 0;
            lastAnswerCorrect = grade.passed();
            taskProgress.setIsCorrect(grade.passed());
            taskProgress.setAttempts(taskProgress.getAttempts() + 1);
            completeTask(task, taskProgress, destProgress, userId, journeyId, grade.points());
            reviewed = assigned; // nộp một lần là xong: xem lại đúng bộ câu đã giao
        } else {
            // ── Nộp bài cả nhiệm vụ một lần ──
            GradeResult grade = gradeTask(task, request.answers());
            correctCount = grade.correct();
            questionIndex = 0;
            lastAnswerCorrect = grade.passed();
            taskProgress.setIsCorrect(grade.passed());
            if (grade.passed()) {
                completeTask(task, taskProgress, destProgress, userId, journeyId);
            } else {
                registerFailedAttempt(taskProgress, max, userId, taskId, journeyId);
            }
            // Chỉ xem lại khi đã kết thúc (đúng hết hoặc hết lượt), để không lộ đáp án cho lượt sau
            if (taskProgress.getStatus() == TaskProgressStatus.COMPLETED
                    || taskProgress.getStatus() == TaskProgressStatus.FAILED) {
                reviewed = task.questions();
            }
        }

        taskProgressRepository.save(taskProgress);
        destinationProgressRepository.save(destProgress);
        finishDestinationIfDone(journey, destProgress, userId);
        journeyRepository.save(journey);

        return JourneyTaskProgressResponse.fromEntity(taskProgress).toBuilder()
                .maxAttempts(max)
                .attemptsRemaining(Math.max(0, max - taskProgress.getAttempts()))
                .totalQuestions(total)
                .correctCount(correctCount)
                .questionIndex(questionIndex)
                .lastAnswerCorrect(lastAnswerCorrect)
                .review(buildReview(reviewed, request))
                .build();
    }

    /** Xem lại từng câu: đúng/sai, đáp án đúng và giải thích. Chỉ gọi khi được phép lộ đáp án. */
    private List<JourneyTaskProgressResponse.QuestionReview> buildReview(List<TourInfo.QuestionInfo> questions,
                                                                         SubmitTaskRequest request) {
        if (questions == null || questions.isEmpty()) return null;
        return questions.stream().map(q -> {
            boolean text = "TEXT".equals(q.questionType());
            Long correctId = text || q.answers() == null ? null : q.answers().stream()
                    .filter(TourInfo.AnswerInfo::correct)
                    .map(TourInfo.AnswerInfo::answerId)
                    .findFirst().orElse(null);
            String correctText = null;
            if (text) {
                String lang = org.springframework.context.i18n.LocaleContextHolder.getLocale().getLanguage();
                String localizedExpected = "ja".equalsIgnoreCase(lang) && q.expectedTextJa() != null && !q.expectedTextJa().isBlank()
                        ? q.expectedTextJa()
                        : "en".equalsIgnoreCase(lang) && q.expectedTextEn() != null && !q.expectedTextEn().isBlank()
                        ? q.expectedTextEn()
                        : q.expectedText();
                if (localizedExpected != null) {
                    // Hiện nguyên văn (có dấu) đáp án đầu tiên theo ngôn ngữ của khách; nhiều đáp án ngăn bởi ';' hoặc '；'
                    correctText = java.util.Arrays.stream(localizedExpected.split("[;；]"))
                            .map(String::trim).filter(s -> !s.isEmpty()).findFirst().orElse(null);
                }
            }
            boolean ordering = "ORDERING".equals(q.questionType());
            boolean matching = "MATCHING".equals(q.questionType());
            return new JourneyTaskProgressResponse.QuestionReview(
                    q.questionId(), isAnswerCorrect(q, findAnswerFor(request, q.questionId())),
                    ordering || matching ? null : correctId, correctText,
                    q.explanation() != null && !q.explanation().isBlank() ? q.explanation().trim() : null,
                    ordering ? correctOrder(q) : null,
                    q.number() != null ? q.number().correct() : null,
                    matching ? correctMatches(q) : null);
        }).toList();
    }

    /**
     * Câu đố chấm theo từng câu: trả lời MỘT câu (theo thứ tự), xem ngay đúng/sai + đáp án + giải thích.
     * Mỗi câu chỉ trả lời một lần nên lộ đáp án không ảnh hưởng gì; trả lời xong câu cuối thì hoàn thành nhiệm vụ
     * và chốt điểm (cộng vào ví điểm một lần).
     */
    @Transactional
    public JourneyTaskProgressResponse answerQuestion(Long journeyId, Long taskId, Long questionId,
                                                      SubmitTaskRequest request, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);
        JourneyTaskProgress taskProgress = findTaskProgress(journeyId, taskId);
        JourneyDestinationProgress destProgress = taskProgress.getDestinationProgress();
        if (!destProgress.isCheckedIn()) {
            throw new BusinessException("DEST-NOT-CHECKED-IN", "Bạn cần check-in tại điểm đến trước khi làm nhiệm vụ");
        }
        if (taskProgress.getStatus() == TaskProgressStatus.COMPLETED
                || taskProgress.getStatus() == TaskProgressStatus.FAILED) {
            throw new BusinessException("TASK-ALREADY-DONE", "Bạn đã làm xong nhiệm vụ này");
        }
        if (taskProgress.getStatus() == TaskProgressStatus.SKIPPED
                || destProgress.getStatus() == DestinationProgressStatus.SKIPPED) {
            throw new BusinessException("TASK-SKIPPED", "Nhiệm vụ này đã đóng vì bạn đã chuyển sang điểm tiếp theo");
        }
        if (journey.getStatus() != JourneyStatus.IN_PROGRESS) {
            throw new BusinessException("JOURNEY-NOT-ACTIVE", "Hành trình hiện không ở trạng thái hoạt động");
        }

        TourInfo.TourTaskInfo task = requireTaskInfo(journey, taskId);
        if (!task.perQuestionPoints() || task.requiresLocation()) {
            throw new BusinessException("TASK-NOT-PER-QUESTION", "Nhiệm vụ này nộp bài một lần, không trả lời từng câu");
        }
        List<TourInfo.QuestionInfo> questions = resolveAssignedQuestions(taskProgress, task, true);
        int total = questions.size();
        int index = taskProgress.getCurrentQuestionIndex() == null ? 0 : taskProgress.getCurrentQuestionIndex();
        if (index >= total) {
            throw new BusinessException("TASK-ALREADY-DONE", "Bạn đã trả lời hết câu hỏi của nhiệm vụ này");
        }
        TourInfo.QuestionInfo current = questions.get(index);
        if (!current.questionId().equals(questionId)) {
            throw new BusinessException("QUESTION-OUT-OF-ORDER", "Hãy trả lời câu hỏi hiện tại của nhiệm vụ");
        }

        boolean correct = isAnswerCorrect(current, findAnswerFor(request, questionId));
        if (taskProgress.getStartedAt() == null) taskProgress.setStartedAt(Instant.now());
        taskProgress.setStatus(TaskProgressStatus.IN_PROGRESS);
        String answered = describeSubmission(request);
        if (answered != null) {
            String prev = taskProgress.getUserAnswer();
            taskProgress.setUserAnswer(index == 0 || prev == null ? answered : prev + " | " + answered);
        }
        int correctCount = (index == 0 || taskProgress.getCorrectCount() == null ? 0 : taskProgress.getCorrectCount())
                + (correct ? 1 : 0);
        int points = (index == 0 || taskProgress.getPartialPoints() == null ? 0 : taskProgress.getPartialPoints())
                + (correct && current.points() != null ? current.points() : 0);
        taskProgress.setCorrectCount(correctCount);
        taskProgress.setPartialPoints(points);
        taskProgress.setCurrentQuestionIndex(index + 1);

        if (index + 1 >= total) {
            taskProgress.setIsCorrect(correctCount == total);
            taskProgress.setAttempts(taskProgress.getAttempts() + 1);
            completeTask(task, taskProgress, destProgress, userId, journeyId, points);
        }

        taskProgressRepository.save(taskProgress);
        destinationProgressRepository.save(destProgress);
        finishDestinationIfDone(journey, destProgress, userId);
        journeyRepository.save(journey);

        int max = task.maxAttempts() != null ? task.maxAttempts() : 3;
        return JourneyTaskProgressResponse.fromEntity(taskProgress).toBuilder()
                .pointsEarned(points)
                .maxAttempts(max)
                .attemptsRemaining(Math.max(0, max - taskProgress.getAttempts()))
                .totalQuestions(total)
                .correctCount(correctCount)
                .questionIndex(index + 1)
                .lastAnswerCorrect(correct)
                .review(buildReview(List.of(current), request))
                .build();
    }

    /** Đúng hết: nhận trọn điểm nhiệm vụ, cộng một lần. */
    private void completeTask(TourInfo.TourTaskInfo task, JourneyTaskProgress taskProgress,
                              JourneyDestinationProgress destProgress, Long userId, Long journeyId) {
        completeTask(task, taskProgress, destProgress, userId, journeyId, task.points() != null ? task.points() : 0);
    }

    /** Hoàn thành nhiệm vụ với số điểm cho trước (câu đố chấm theo từng câu có thể nhận một phần điểm). */
    private void completeTask(TourInfo.TourTaskInfo task, JourneyTaskProgress taskProgress,
                              JourneyDestinationProgress destProgress, Long userId, Long journeyId, int points) {
        taskProgress.setStatus(TaskProgressStatus.COMPLETED);
        taskProgress.setPointsEarned(points);
        taskProgress.setCompletedAt(Instant.now());

        if (points > 0) {
            gamificationService.awardPoints(
                    userId,
                    points,
                    PointTransactionType.EARNED_TASK,
                    "TASK_" + task.taskId() + "_J_" + journeyId,
                    "Hoàn thành nhiệm vụ: " + taskProgress.getTaskName()
            );
        }
        destProgress.setTasksCompleted(destProgress.getTasksCompleted() + 1);
        if (eventPublisher != null) {
            boolean isPerfect = Boolean.TRUE.equals(taskProgress.getIsCorrect());
            boolean hasSpecialReward = points >= 50;
            eventPublisher.publishEvent(new TaskCompletedEvent(
                    userId,
                    journeyId,
                    task.taskType(),
                    true,
                    isPerfect,
                    100.0,
                    hasSpecialReward
            ));
        }
    }

    /** Một lần làm không đạt: không có điểm; hết lượt thì nhiệm vụ thất bại. */
    private void registerFailedAttempt(JourneyTaskProgress taskProgress, int max, Long userId, Long taskId, Long journeyId) {
        taskProgress.setAttempts(taskProgress.getAttempts() + 1);
        taskProgress.setPointsEarned(0);
        if (taskProgress.getAttempts() >= max) {
            taskProgress.setStatus(TaskProgressStatus.FAILED);
            log.info("Du khách {} hết lượt làm nhiệm vụ {} (journey {})", userId, taskId, journeyId);
        }
        if (eventPublisher != null) {
            eventPublisher.publishEvent(new TaskCompletedEvent(
                    userId,
                    journeyId,
                    null,
                    false,
                    false,
                    0.0,
                    false
            ));
        }
    }

    /**
     * Bổ sung nhiệm vụ đang mở của điểm đến mà hành trình chưa có (hành trình chụp danh sách nhiệm vụ lúc bắt đầu;
     * nhiệm vụ được phát hành sau đó sẽ được thêm khi du khách check-in), rồi cập nhật tổng số nhiệm vụ.
     */
    private void syncMissingTasks(JourneyDestinationProgress destProgress, TourInfo.TourDestinationInfo destInfo) {
        if (destInfo.tasks() == null || destInfo.tasks().isEmpty()) return;
        java.util.Set<Long> existing = destProgress.getTasks().stream()
                .map(JourneyTaskProgress::getTaskId)
                .collect(java.util.stream.Collectors.toSet());
        for (TourInfo.TourTaskInfo tInfo : destInfo.tasks()) {
            if (existing.contains(tInfo.taskId())) continue;
            destProgress.addTask(JourneyTaskProgress.builder()
                    .taskId(tInfo.taskId())
                    .taskName(tInfo.taskName())
                    .taskType(tInfo.taskType())
                    .orderIndex(tInfo.orderIndex())
                    .status(TaskProgressStatus.NOT_STARTED)
                    .pointsEarned(0)
                    .attempts(0)
                    .build());
            log.info("Bổ sung nhiệm vụ {} vào hành trình tại điểm đến {}", tInfo.taskId(), destProgress.getDestinationName());
        }
        destProgress.setTotalTasks(destProgress.getTasks().size());
    }

    /** Điểm đến xong khi mọi nhiệm vụ đã có kết quả (hoàn thành hoặc hết lượt); sau đó mở điểm kế tiếp. */
    private void finishDestinationIfDone(Journey journey, JourneyDestinationProgress destProgress, Long userId) {
        if (!destProgress.isCheckedIn()
                || destProgress.getStatus() == DestinationProgressStatus.COMPLETED
                || destProgress.getStatus() == DestinationProgressStatus.SKIPPED) {
            return;
        }
        boolean allFinished = destProgress.getTasks().stream().allMatch(t ->
                t.getStatus() == TaskProgressStatus.COMPLETED
                        || t.getStatus() == TaskProgressStatus.FAILED
                        || t.getStatus() == TaskProgressStatus.SKIPPED);
        if (!allFinished) return;

        destProgress.setStatus(DestinationProgressStatus.COMPLETED);
        destProgress.setCompletedAt(Instant.now());
        log.info("Hoàn thành toàn bộ nhiệm vụ tại điểm đến {}", destProgress.getDestinationName());

        int nextOrder = destProgress.getOrderIndex() + 1;
        journey.setCurrentDestinationOrder(nextOrder);

        destinationProgressRepository.findByJourneyIdAndOrderIndex(journey.getId(), nextOrder)
                .ifPresent(nextDest -> {
                    nextDest.setStatus(DestinationProgressStatus.IN_PROGRESS);
                    destinationProgressRepository.save(nextDest);
                });
        destinationProgressRepository.save(destProgress);

        long completedDests = journey.getDestinations().stream()
                .filter(d -> d.getStatus() == DestinationProgressStatus.COMPLETED || d.getStatus() == DestinationProgressStatus.SKIPPED)
                .count();

        if (completedDests >= journey.getTotalDestinations()) {
            completeJourney(journey, userId);
        }
    }

    /**
     * Kết thúc hành trình (dù điểm cuối xong bằng nhiệm vụ hay bị bỏ qua): đánh dấu booking hoàn thành
     * và cộng thưởng hoàn thành — chỉ khi du khách không bỏ qua điểm đến nào.
     */
    private void completeJourney(Journey journey, Long userId) {
        journey.setStatus(JourneyStatus.COMPLETED);
        journey.setCompletedAt(Instant.now());
        log.info("Du khách {} đã đi hết hành trình Tour {} (mức {})", userId, journey.getTourName(), journey.completionRank());

        markBookingCompleted(journey, journey.getCompletedAt());

        int bonus = journey.completionBonusPoints();
        if (bonus > 0) {
            gamificationService.awardPoints(
                    userId,
                    bonus,
                    PointTransactionType.EARNED_TOUR,
                    "TOUR_COMPLETION_" + journey.getId(),
                    "Thưởng hoàn thành trọn vẹn hành trình " + journey.getTourName()
            );
        }

        if (eventPublisher != null) {
            List<Long> destinationIds = journey.getDestinations() != null
                    ? journey.getDestinations().stream()
                        .map(JourneyDestinationProgress::getDestinationId)
                        .filter(java.util.Objects::nonNull)
                        .distinct()
                        .toList()
                    : List.of();
            eventPublisher.publishEvent(new TourCompletedEvent(userId, journey.getId(), journey.getTourId(), destinationIds));
        }
    }

    // ── Chấm bài ───────────────────────────────────────────────────────────────

    /** @param points tổng điểm của các câu trả lời đúng (chỉ có ý nghĩa với câu hỏi mang điểm riêng) */
    private record GradeResult(int total, int correct, int points) {
        boolean passed() {
            return correct == total;
        }
    }

    /** Chấm cả nhiệm vụ thường; câu bỏ trống tính là sai. Nhiệm vụ không có câu hỏi thì đạt ngay. */
    private GradeResult gradeTask(TourInfo.TourTaskInfo task, List<SubmitTaskRequest.QuestionAnswer> submitted) {
        return gradeQuestions(task.questions() == null ? List.of() : task.questions(), submitted);
    }

    private GradeResult gradeQuestions(List<TourInfo.QuestionInfo> questions, List<SubmitTaskRequest.QuestionAnswer> submitted) {
        Map<Long, SubmitTaskRequest.QuestionAnswer> byQuestion = new HashMap<>();
        if (submitted != null) {
            for (SubmitTaskRequest.QuestionAnswer a : submitted) {
                if (a != null && a.questionId() != null) byQuestion.put(a.questionId(), a);
            }
        }
        int correct = 0;
        int points = 0;
        for (TourInfo.QuestionInfo q : questions) {
            if (isAnswerCorrect(q, byQuestion.get(q.questionId()))) {
                correct++;
                points += q.points() != null ? q.points() : 0;
            }
        }
        return new GradeResult(questions.size(), correct, points);
    }

    private boolean isAnswerCorrect(TourInfo.QuestionInfo q, SubmitTaskRequest.QuestionAnswer given) {
        if (given == null) return false;
        if ("TEXT".equals(q.questionType()) && q.lenientText()) {
            // Tour 5 bước: không phân biệt dấu / hoa thường / khoảng trắng; nhiều đáp án ngăn bởi ';' (hỗ trợ VI / EN / JA)
            if (normalizeText(given.text()).isEmpty()) return false;
            boolean hasExpected = TextAnswerMatcher.hasAnyExpected(
                    q.expectedText(), q.expectedTextEn(), q.expectedTextJa());
            return !hasExpected || TextAnswerMatcher.matchesAny(
                    given.text(), q.expectedText(), q.expectedTextEn(), q.expectedTextJa());
        }
        if ("TEXT".equals(q.questionType())) {
            String actual = normalizeText(given.text());
            if (actual.isEmpty()) return false;
            String expected = normalizeText(q.expectedText());
            return expected.isEmpty() || expected.equalsIgnoreCase(actual);
        }
        if ("ORDERING".equals(q.questionType())) {
            return given.answerIds() != null && given.answerIds().equals(correctOrder(q));
        }
        if ("MATCHING".equals(q.questionType())) {
            // Đúng toàn bộ mới tính đúng: mỗi mục cột A phải nối đúng một lần với mục cột B của nó.
            if (given.matches() == null || q.answers() == null || q.answers().isEmpty()) return false;
            Map<Long, Integer> givenByLeft = new HashMap<>();
            for (SubmitTaskRequest.MatchPair p : given.matches()) {
                if (p == null || p.leftId() == null || p.rightKey() == null) continue;
                if (givenByLeft.put(p.leftId(), p.rightKey()) != null) return false; // nối trùng một mục cột A
            }
            List<SubmitTaskRequest.MatchPair> expected = correctMatches(q);
            return givenByLeft.size() == expected.size()
                    && expected.stream().allMatch(e -> e.rightKey().equals(givenByLeft.get(e.leftId())));
        }
        if ("NUMBER".equals(q.questionType())) {
            TourInfo.NumberSpec n = q.number();
            return n != null && given.numberValue() != null
                    && Math.abs(given.numberValue() - n.correct()) <= n.tolerance();
        }
        return given.answerId() != null
                && q.answers().stream().anyMatch(x -> x.correct() && x.answerId().equals(given.answerId()));
    }

    private SubmitTaskRequest.QuestionAnswer findAnswerFor(SubmitTaskRequest request, Long questionId) {
        if (request.answers() == null) return null;
        return request.answers().stream()
                .filter(a -> a != null && questionId.equals(a.questionId()))
                .findFirst()
                .orElse(null);
    }

    private String normalizeText(String value) {
        return value == null ? "" : value.trim().replaceAll("\\s+", " ");
    }

    private String describeSubmission(SubmitTaskRequest request) {
        if (request.answers() == null || request.answers().isEmpty()) return null;
        StringBuilder sb = new StringBuilder();
        for (SubmitTaskRequest.QuestionAnswer a : request.answers()) {
            if (a == null) continue;
            if (sb.length() > 0) sb.append(" | ");
            sb.append(a.questionId()).append(':');
            sb.append(a.answerId() != null ? "answer=" + a.answerId() : "text=" + normalizeText(a.text()));
        }
        return sb.toString();
    }

    // ── Kiểm tra vị trí (câu hỏi gắn với địa điểm) ─────────────────────────────

    private record LocationCheck(boolean unlocked, Integer distanceMeters, String failureCode, String failureMessage) {
        static LocationCheck ok(Integer distance) {
            return new LocationCheck(true, distance, null, null);
        }

        static LocationCheck fail(Integer distance, String code, String message) {
            return new LocationCheck(false, distance, code, message);
        }
    }

    /**
     * Mở khóa bằng một trong hai cách: quét đúng mã QR của địa điểm, hoặc đứng trong bán kính của địa điểm.
     * Nhiệm vụ {@code qrRequired} (hoạt động thực địa của tour 5 bước) chỉ mở bằng QR; GPS chỉ để báo khoảng cách.
     */
    private LocationCheck checkLocation(TourInfo.TourTaskInfo task, TourInfo.QuestionInfo q,
                                        BigDecimal latitude, BigDecimal longitude, String qrValue) {
        boolean hasCoords = q.stationLatitude() != null && q.stationLongitude() != null;
        boolean hasQr = q.stationQrToken() != null && !q.stationQrToken().isBlank();
        if (!hasCoords && !hasQr) return LocationCheck.ok(null); // câu hỏi chưa gắn địa điểm: không có gì để kiểm tra

        if (task.qrRequired() && hasQr) {
            Integer distance = hasCoords && latitude != null && longitude != null
                    ? GeoUtils.haversineMeters(latitude, longitude, q.stationLatitude(), q.stationLongitude()).intValue()
                    : null;
            if (qrValue == null || qrValue.isBlank()) {
                return LocationCheck.fail(distance, "QR-REQUIRED",
                        "Hoàn thành hoạt động rồi quét mã QR tại điểm để mở câu hỏi");
            }
            return qrValue.trim().equalsIgnoreCase(q.stationQrToken().trim())
                    ? LocationCheck.ok(distance)
                    : LocationCheck.fail(distance, "QR-INVALID", "Mã QR không khớp với điểm hoạt động này");
        }

        if (qrValue != null && !qrValue.isBlank()) {
            if (hasQr && qrValue.trim().equalsIgnoreCase(q.stationQrToken().trim())) {
                return LocationCheck.ok(null);
            }
            return LocationCheck.fail(null, "QR-INVALID", "Mã QR không khớp với địa điểm của câu hỏi này");
        }

        if (skipLocationCheck) {
            log.warn("[DEV] Bỏ kiểm tra GPS khi mở câu hỏi {}", q.questionId());
            return LocationCheck.ok(null);
        }
        if (latitude == null || longitude == null || !hasCoords) {
            return LocationCheck.fail(null, "GPS-REQUIRED",
                    "Hãy đến đúng địa điểm của câu hỏi (bật định vị GPS) hoặc quét mã QR tại đó để mở câu hỏi");
        }

        int distance = GeoUtils.haversineMeters(latitude, longitude, q.stationLatitude(), q.stationLongitude()).intValue();
        int allowed = q.stationRadiusMeters() != null ? q.stationRadiusMeters() : 50;
        if (distance > allowed) {
            return LocationCheck.fail(distance, "GPS-OUT-OF-PUZZLE-ZONE",
                    String.format("Bạn đang cách địa điểm của câu hỏi %d mét (yêu cầu trong phạm vi %d mét). Hãy đến gần hơn hoặc quét mã QR tại đó", distance, allowed));
        }
        return LocationCheck.ok(distance);
    }

    // ── Chuyển đổi dữ liệu trả về (không bao giờ kèm đáp án đúng hay mã QR) ─────

    /**
     * Rút ngẫu nhiên và khóa cố định bộ câu hỏi cho từng du khách (chống truyền miệng & chống thoát ra vào lại đổi câu):
     * - QUIZ (perQuestionPoints && !requiresLocation): tối đa {@link com.journeygo.modules.tour.service.TourSubmissionValidator#QUIZ_DRAW_COUNT} (2) câu.
     * - REAL_WORLD (requiresLocation): 1 câu sau trải nghiệm.
     * Các trường hợp còn lại (hoặc ngân hàng không vượt ngưỡng) trả nguyên danh sách.
     */
    private List<TourInfo.QuestionInfo> resolveAssignedQuestions(JourneyTaskProgress progress,
                                                                 TourInfo.TourTaskInfo task,
                                                                 boolean allowPersist) {
        List<TourInfo.QuestionInfo> pool = task.questions() == null ? List.of() : task.questions();
        int drawLimit = (task.requiresLocation() && task.qrRequired())
                ? 1
                : (task.perQuestionPoints()
                        ? com.journeygo.modules.tour.service.TourSubmissionValidator.QUIZ_DRAW_COUNT
                        : pool.size());
        if (pool.size() <= drawLimit) {
            return pool;
        }

        // Thử đọc lại bộ câu hỏi đã khóa trước đó cho hành trình này.
        String saved = progress.getAssignedQuestionIds();
        if (saved != null && !saved.isBlank()) {
            Map<Long, TourInfo.QuestionInfo> byId = new HashMap<>();
            for (TourInfo.QuestionInfo q : pool) {
                if (q.questionId() != null) byId.put(q.questionId(), q);
            }
            List<TourInfo.QuestionInfo> matched = new ArrayList<>();
            for (String rawId : saved.split(",")) {
                try {
                    TourInfo.QuestionInfo found = byId.get(Long.parseLong(rawId.trim()));
                    if (found != null) matched.add(found);
                } catch (NumberFormatException ignored) {
                    // Bỏ qua ID lỗi, sẽ rút lại bên dưới nếu không đủ
                }
            }
            if (matched.size() == drawLimit) {
                return matched;
            }
        }

        // Chưa có (hoặc câu cũ bị xóa khi sửa tour) → rút ngẫu nhiên cố định theo progress.
        List<TourInfo.QuestionInfo> shuffled = new ArrayList<>(pool);
        long seed = progress.getId() != null
                ? progress.getId() * 37L + (task.taskId() == null ? 0L : task.taskId())
                : System.nanoTime();
        java.util.Collections.shuffle(shuffled, new java.util.Random(seed));
        List<TourInfo.QuestionInfo> chosen = List.copyOf(shuffled.subList(0, drawLimit));
        String encoded = chosen.stream()
                .map(TourInfo.QuestionInfo::questionId)
                .filter(java.util.Objects::nonNull)
                .map(String::valueOf)
                .collect(java.util.stream.Collectors.joining(","));
        if (!encoded.isBlank()) {
            progress.setAssignedQuestionIds(encoded);
            if (allowPersist) {
                taskProgressRepository.save(progress);
            }
        }
        return chosen;
    }

    private TaskQuestionsResponse.Question toTouristQuestion(TourInfo.QuestionInfo q) {
        return toTouristQuestion(q, null);
    }

    private TaskQuestionsResponse.Question toTouristQuestion(TourInfo.QuestionInfo q, Long journeyId) {
        String type = q.questionType();
        List<TaskQuestionsResponse.Option> options;
        if ("TEXT".equals(type) || "NUMBER".equals(type) || q.answers() == null) {
            options = List.of();
        } else if ("ORDERING".equals(type)) {
            options = shuffledForOrdering(q).stream()
                    .map(x -> new TaskQuestionsResponse.Option(x.answerId(), x.content(), null, null))
                    .toList();
        } else if ("MULTIPLE_CHOICE".equals(type) && journeyId != null && q.answers().size() > 1) {
            // Xáo trộn vị trí A/B/C/D cố định theo journeyId + questionId để chống truyền miệng "chọn câu B".
            List<TourInfo.AnswerInfo> shuffled = new ArrayList<>(q.answers());
            long seed = journeyId * 53L + (q.questionId() == null ? 0L : q.questionId()) * 17L;
            java.util.Collections.shuffle(shuffled, new java.util.Random(seed));
            options = shuffled.stream()
                    .map(x -> new TaskQuestionsResponse.Option(x.answerId(), x.content(), x.orderIndex(), x.imageUrl()))
                    .toList();
        } else {
            options = q.answers().stream()
                    .map(x -> new TaskQuestionsResponse.Option(x.answerId(), x.content(), x.orderIndex(), x.imageUrl()))
                    .toList();
        }
        // Nối cột: options = cột A (đúng thứ tự nhập); cột B xáo trộn, key = vị trí sau khi xáo (không lộ cặp đúng).
        List<TaskQuestionsResponse.MatchOption> matchOptions = null;
        if ("MATCHING".equals(type) && q.answers() != null) {
            List<TourInfo.AnswerInfo> rights = shuffledForMatching(q);
            matchOptions = new java.util.ArrayList<>(rights.size());
            for (int i = 0; i < rights.size(); i++) {
                matchOptions.add(new TaskQuestionsResponse.MatchOption(i, rights.get(i).matchText()));
            }
        }
        TourInfo.NumberSpec number = q.number();
        return new TaskQuestionsResponse.Question(
                q.questionId(), q.content(), type, q.orderIndex(), options,
                number == null ? null : number.min(),
                number == null ? null : number.max(),
                matchOptions);
    }

    /**
     * Cột B của câu nối cột theo thứ tự hiện cho khách: xáo trộn cố định theo id câu hỏi (seed khác câu xếp thứ tự)
     * và không bao giờ thẳng hàng với cột A. Server tính lại đúng thứ tự này để đổi key → cặp khi chấm.
     */
    private List<TourInfo.AnswerInfo> shuffledForMatching(TourInfo.QuestionInfo q) {
        List<TourInfo.AnswerInfo> items = new java.util.ArrayList<>(q.answers());
        long seed = (q.questionId() == null ? 0 : q.questionId()) * 31 + 7;
        java.util.Collections.shuffle(items, new java.util.Random(seed));
        if (items.size() > 1) {
            List<Long> ids = items.stream().map(TourInfo.AnswerInfo::answerId).toList();
            List<Long> original = q.answers().stream().map(TourInfo.AnswerInfo::answerId).toList();
            if (ids.equals(original)) java.util.Collections.rotate(items, 1);
        }
        return items;
    }

    /** Câu nối cột: các cặp đúng (id cột A → key cột B theo thứ tự đã xáo cho khách). */
    private List<SubmitTaskRequest.MatchPair> correctMatches(TourInfo.QuestionInfo q) {
        List<TourInfo.AnswerInfo> rights = shuffledForMatching(q);
        List<SubmitTaskRequest.MatchPair> pairs = new java.util.ArrayList<>(rights.size());
        for (TourInfo.AnswerInfo left : q.answers()) {
            for (int k = 0; k < rights.size(); k++) {
                if (rights.get(k).answerId().equals(left.answerId())) {
                    pairs.add(new SubmitTaskRequest.MatchPair(left.answerId(), k));
                    break;
                }
            }
        }
        return pairs;
    }

    /**
     * Xáo trộn các mục của câu xếp thứ tự, cố định theo id câu hỏi (mở lại vẫn cùng thứ tự, bản dịch cache được)
     * và không bao giờ trùng thứ tự đúng.
     */
    private List<TourInfo.AnswerInfo> shuffledForOrdering(TourInfo.QuestionInfo q) {
        List<TourInfo.AnswerInfo> items = new java.util.ArrayList<>(q.answers());
        java.util.Collections.shuffle(items, new java.util.Random(q.questionId() == null ? 0 : q.questionId()));
        List<Long> shuffledIds = items.stream().map(TourInfo.AnswerInfo::answerId).toList();
        if (items.size() > 1 && shuffledIds.equals(correctOrder(q))) {
            java.util.Collections.rotate(items, 1);
        }
        return items;
    }

    /** Câu xếp thứ tự: id các mục theo thứ tự đúng (thứ tự đối tác nhập). */
    private List<Long> correctOrder(TourInfo.QuestionInfo q) {
        if (q.answers() == null) return List.of();
        return q.answers().stream()
                .sorted(Comparator.comparing(a -> a.orderIndex() == null ? 0 : a.orderIndex()))
                .map(TourInfo.AnswerInfo::answerId)
                .toList();
    }


    /** Trạm theo thứ tự câu hỏi; trạm sau câu hiện tại bị ẩn tọa độ để không lộ trước điểm đến kế tiếp. */
    private List<TaskQuestionsResponse.Station> toStationList(List<TourInfo.QuestionInfo> questions, int currentIndex) {
        if (questions == null) return List.of();
        List<TaskQuestionsResponse.Station> result = new java.util.ArrayList<>(questions.size());
        for (int i = 0; i < questions.size(); i++) {
            TourInfo.QuestionInfo q = questions.get(i);
            String name = q.stationName() != null ? q.stationName() : "Trạm " + (i + 1);
            result.add(i <= currentIndex
                    ? new TaskQuestionsResponse.Station(name, q.stationLatitude(), q.stationLongitude(), q.stationRadiusMeters())
                    : new TaskQuestionsResponse.Station(name, null, null, q.stationRadiusMeters()));
        }
        return result;
    }

    private TaskQuestionsResponse.Station toStation(TourInfo.QuestionInfo q) {
        if (q.stationLatitude() == null && q.stationLongitude() == null && q.stationName() == null) return null;
        return new TaskQuestionsResponse.Station(q.stationName(), q.stationLatitude(), q.stationLongitude(), q.stationRadiusMeters());
    }

    // ── Tra cứu ────────────────────────────────────────────────────────────────

    private TourInfo.QuestionInfo currentQuestion(TourInfo.TourTaskInfo task, JourneyTaskProgress progress) {
        if (task.questions() == null || task.questions().isEmpty()) return null;
        int index = Math.min(progress.getCurrentQuestionIndex(), task.questions().size() - 1);
        return task.questions().get(index);
    }

    private JourneyTaskProgress findTaskProgress(Long journeyId, Long taskId) {
        return taskProgressRepository.findByJourneyId(journeyId)
                .stream()
                .filter(t -> t.getTaskId().equals(taskId))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Task in Journey", taskId));
    }

    private TourInfo.TourTaskInfo findTaskInfo(Journey journey, Long taskId) {
        TourInfo tourInfo = tourInfoProvider.getTourInfo(journey.getTourId());
        if (tourInfo == null) return null;
        return tourInfo.destinations().stream()
                .flatMap(d -> d.tasks().stream())
                .filter(t -> t.taskId().equals(taskId))
                .findFirst()
                .orElse(null);
    }

    private TourInfo.TourTaskInfo requireTaskInfo(Journey journey, Long taskId) {
        TourInfo.TourTaskInfo task = findTaskInfo(journey, taskId);
        if (task == null) {
            throw new BusinessException("TASK-NOT-AVAILABLE", "Nhiệm vụ này không còn khả dụng trong tour");
        }
        return task;
    }

    @Transactional
    public JourneyDestinationProgressResponse skipDestination(Long journeyId, Long destinationId, Long userId) {
        Journey journey = findJourneyAndVerifyOwner(journeyId, userId);

        JourneyDestinationProgress destProgress = destinationProgressRepository
                .findByJourneyIdAndDestinationId(journeyId, destinationId)
                .orElseThrow(() -> new ResourceNotFoundException("JourneyDestinationProgress", destinationId));

        // ⚠️ Chỉ bỏ qua được khi hành trình còn đang chạy. Bỏ qua trên hành trình đã kết thúc
        // (COMPLETED) sẽ ghi đè trạng thái điểm đến đã hoàn thành và làm sai mức hoàn thành.
        if (journey.getStatus() != JourneyStatus.IN_PROGRESS) {
            throw new BusinessException("JOURNEY-NOT-ACTIVE", "Hành trình hiện không ở trạng thái hoạt động");
        }
        // Điểm đến đã xong (đã check-in & hoàn thành nhiệm vụ) thì không bỏ qua được —
        // nếu không, du khách có thể "bỏ qua" sau khi đã nhận điểm và huy hiệu.
        if (destProgress.getStatus() == DestinationProgressStatus.COMPLETED) {
            throw new BusinessException("DEST-ALREADY-COMPLETED",
                    "Điểm đến này đã hoàn thành, không thể bỏ qua");
        }
        // Bỏ qua điểm chưa mở (điểm sau) sẽ đánh dấu những điểm đang mở là "đã qua".
        int currentOrder = journey.getCurrentDestinationOrder() != null ? journey.getCurrentDestinationOrder() : 1;
        int destOrder = destProgress.getOrderIndex() != null ? destProgress.getOrderIndex() : 1;
        if (destOrder != currentOrder) {
            throw new BusinessException("DEST-OUT-OF-ORDER",
                    "Bạn chỉ có thể bỏ qua điểm đến đang mở hiện tại");
        }

        Instant now = Instant.now();
        closeUnfinishedTasks(destProgress, now);
        destProgress.setStatus(DestinationProgressStatus.SKIPPED);
        destProgress.setCompletedAt(now);

        int nextOrder = destProgress.getOrderIndex() + 1;
        journey.setCurrentDestinationOrder(nextOrder);

        destinationProgressRepository.findByJourneyIdAndOrderIndex(journeyId, nextOrder)
                .ifPresent(nextDest -> {
                    nextDest.setStatus(DestinationProgressStatus.IN_PROGRESS);
                    destinationProgressRepository.save(nextDest);
                });

        long completedDests = journey.getDestinations().stream()
                .filter(d -> d.getStatus() == DestinationProgressStatus.COMPLETED || d.getStatus() == DestinationProgressStatus.SKIPPED)
                .count();

        if (completedDests >= journey.getTotalDestinations()) {
            completeJourney(journey, userId);
        }

        destinationProgressRepository.save(destProgress);
        journeyRepository.save(journey);

        log.info("Du khách {} đã bỏ qua điểm đến {}", userId, destProgress.getDestinationName());
        return JourneyDestinationProgressResponse.fromEntity(destProgress);
    }

    /**
     * Đóng mọi nhiệm vụ chưa hoàn thành (NOT_STARTED / IN_PROGRESS) của một trạm thành SKIPPED (0 điểm).
     * Các nhiệm vụ đã COMPLETED hoặc FAILED giữ nguyên trạng thái và điểm thưởng đã nhận.
     */
    private int closeUnfinishedTasks(JourneyDestinationProgress destProgress, Instant closedAt) {
        if (destProgress.getTasks() == null || destProgress.getTasks().isEmpty()) return 0;
        int closed = 0;
        for (JourneyTaskProgress task : destProgress.getTasks()) {
            if (task.getStatus() == TaskProgressStatus.NOT_STARTED
                    || task.getStatus() == TaskProgressStatus.IN_PROGRESS) {
                task.setStatus(TaskProgressStatus.SKIPPED);
                task.setPointsEarned(0);
                task.setCompletedAt(closedAt);
                taskProgressRepository.save(task);
                closed++;
            }
        }
        return closed;
    }

    /**
     * Đánh dấu Booking tương ứng đã hoàn thành trải nghiệm.
     *
     * <p>Điều kiện tiên quyết để doanh thu ProviderProfile được xét điều kiện tất toán
     * (Mục 4.1 — "Booking chỉ phát sinh doanh thu có thể tất toán sau khi trải nghiệm hoàn thành").
     *
     * <p>Không để lỗi ở đây làm hỏng luồng Journey — chỉ ghi log cảnh báo.
     */
    private void markBookingCompleted(Journey journey, Instant completedAt) {
        if (journey.getBookingId() == null) {
            return;
        }
        try {
            bookingService.completeBooking(journey.getBookingId(), completedAt);
        } catch (Exception e) {
            log.warn("Không đánh dấu hoàn thành booking {}: {}", journey.getBookingId(), e.getMessage());
        }
    }

    private Journey findJourneyAndVerifyOwner(Long journeyId, Long userId) {
        Journey journey = journeyRepository.findByIdWithDestinations(journeyId)
                .orElseThrow(() -> new ResourceNotFoundException("Journey", journeyId));

        if (!journey.getUserId().equals(userId)) {
            throw new BusinessException("FORBIDDEN-JOURNEY", "Bạn không có quyền truy cập vào hành trình của người khác");
        }
        return journey;
    }
}
