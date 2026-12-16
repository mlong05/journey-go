---
description: Quy tắc chia nhỏ commit một cách khoa học, logic và nguyên tử (atomic commits)
---

# Quy tắc phân chia Git Commit

Khi tạo commit trong repository này, luôn tuân thủ các nguyên tắc sau:

1. **Chia nhỏ tối đa nhưng vẫn khoa học và logic (Atomic Commits):**
   - Mỗi commit chỉ tập trung vào **một mối quan tâm, một tính năng hoặc một tầng rõ ràng** (ví dụ: rule/cấu hình riêng, DB migration + role nền tảng riêng, backend service/API + test riêng, routing/layout shell riêng, màn hình UI tính năng + test riêng, cập nhật từ ngữ/refactor riêng).
   - Không gộp nhiều tính năng hoặc nhiều mảng công việc độc lập (ví dụ vừa sửa luồng duyệt đối tác vừa sửa import Excel tạo tour) vào cùng một commit lớn.

2. **Tính tự nhất quán của từng commit:**
   - Luôn sắp xếp thứ tự commit hợp lý theo tầng phụ thuộc (nền tảng/migration → backend logic → frontend shell → frontend màn hình → refactor/text).
   - Gắn test đi kèm với phần code thay đổi tương ứng nếu cùng phạm vi.

3. **An toàn khi stage file:**
   - Luôn dùng `git add -- <explicit-paths>` cho đúng các file thuộc từng nhóm commit; tuyệt đối không dùng `git add -A` hay `git add .` để tránh lọt file cục bộ chưa được yêu cầu commit.
   - Đặt commit message theo chuẩn **Conventional Commits** (`feat(...)`, `fix(...)`, `refactor(...)`, `chore(...)`, `test(...)`) ngắn gọn, rõ phạm vi.
