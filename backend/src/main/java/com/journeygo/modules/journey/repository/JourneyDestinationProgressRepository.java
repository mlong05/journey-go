package com.journeygo.modules.journey.repository;

import com.journeygo.modules.journey.entity.JourneyDestinationProgress;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface JourneyDestinationProgressRepository extends JpaRepository<JourneyDestinationProgress, Long> {

    List<JourneyDestinationProgress> findByJourneyIdOrderByOrderIndexAsc(Long journeyId);

    Optional<JourneyDestinationProgress> findByJourneyIdAndDestinationId(Long journeyId, Long destinationId);

    Optional<JourneyDestinationProgress> findByJourneyIdAndOrderIndex(Long journeyId, Integer orderIndex);

    @Query("SELECT jdp FROM JourneyDestinationProgress jdp LEFT JOIN FETCH jdp.tasks WHERE jdp.id = :id")
    Optional<JourneyDestinationProgress> findByIdWithTasks(@Param("id") Long id);

    /**
     * ⚠️ SECURITY (BUG-SEC-02): du khách đã check-in tại điểm đến hay chưa.
     * Dùng để mở khoá nội dung văn hóa đầy đủ (media + toàn văn).
     */
    @Query("SELECT COUNT(jdp) FROM JourneyDestinationProgress jdp "
            + "WHERE jdp.journey.userId = :userId AND jdp.destinationId = :destinationId AND jdp.checkedIn = true")
    long countCheckedInByUserIdAndDestinationId(@Param("userId") Long userId,
                                                @Param("destinationId") Long destinationId);

    /**
     * ⚠️ SECURITY (BUG-SEC-02): danh sách id điểm đến mà du khách đã check-in
     * (dùng để quyết định nội dung nào được mở khoá đầy đủ cho họ).
     */
    @Query("SELECT DISTINCT jdp.destinationId FROM JourneyDestinationProgress jdp "
            + "WHERE jdp.journey.userId = :userId AND jdp.checkedIn = true")
    List<Long> findCheckedInDestinationIdsByUserId(@Param("userId") Long userId);
}
