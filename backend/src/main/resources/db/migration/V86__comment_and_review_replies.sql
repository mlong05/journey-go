-- Thêm hỗ trợ trả lời bình luận (2 cấp) cho Cộng đồng và trao đổi 2 chiều (Người đánh giá ↔ Nhà tour) cho Đánh giá tour.

ALTER TABLE post_comments
    ADD COLUMN IF NOT EXISTS parent_comment_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS reply_to_author_name VARCHAR(150) NULL;

CREATE INDEX IF NOT EXISTS idx_comments_parent_id ON post_comments (parent_comment_id);

ALTER TABLE tour_customer_review_replies
    ADD COLUMN IF NOT EXISTS author_role VARCHAR(20) NOT NULL DEFAULT 'PROVIDER',
    ADD COLUMN IF NOT EXISTS author_avatar_url VARCHAR(500) NULL;
