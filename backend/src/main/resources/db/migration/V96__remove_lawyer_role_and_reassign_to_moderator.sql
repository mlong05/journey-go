-- Gộp tính năng thẩm định pháp lý hồ sơ đối tác vào CONTENT_MODERATOR và xóa role LAWYER.
UPDATE users
SET role_id = (SELECT id FROM roles WHERE name = 'CONTENT_MODERATOR')
WHERE role_id = (SELECT id FROM roles WHERE name = 'LAWYER')
  AND EXISTS (SELECT 1 FROM roles WHERE name = 'CONTENT_MODERATOR');

UPDATE notifications
SET link = '/moderator/partners'
WHERE link = '/lawyer';

DELETE FROM roles WHERE name = 'LAWYER';
