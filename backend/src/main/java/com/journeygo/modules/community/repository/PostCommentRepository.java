package com.journeygo.modules.community.repository;

import com.journeygo.modules.community.entity.PostComment;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface PostCommentRepository extends JpaRepository<PostComment, Long> {

    Page<PostComment> findByPostIdAndHiddenFalseOrderByCreatedAtAsc(Long postId, Pageable pageable);

    List<PostComment> findByParentCommentId(Long parentCommentId);

    int countByPostIdAndHiddenFalse(Long postId);

    void deleteByPostId(Long postId);
}
