/// Ô chọn NGÂN HÀNG có tìm kiếm (combobox) — dùng cho form yêu cầu đổi hành khách.
///
/// ── Vì sao không dùng `DropdownButtonFormField` ──
/// `DropdownButtonFormField` KHÔNG cho gõ ⇒ khách phải cuộc tìm trong ~20 ngân hàng.
/// Ở đây dùng `DropdownMenu` (Flutter 3.47+) với `enableFilter` + `enableSearch`:
/// gõ "V" ⇒ ra "VCB", gõ "tech" ⇒ ra "Techcombank".
///
/// ── Quy ước hiển thị ──
/// • Nhãn trong ô: "VCB · Vietcombank" (mã + tên gọn) — dễ quét mắt.
/// • Giá trị gửi lên backend: TÊN NGÂN HÀNG ĐẦY ĐỦ (xem `BankOption.value`)
///   để Admin đọc dễ hiểu khi chuyển khoản thủ công.
/// • Lựa chọn "Khác" luôn ở CUỐI — khách nhập tay ngân hàng ngoài danh sách.
library;

import 'package:flutter/material.dart';

import '../../core/constants/bank_list.dart';

/// Bỏ dấu tiếng Việt + ký tự đặc biệt, chuyển về chữ thường.
String _normalizeBankText(String text) {
  return text
      .toLowerCase()
      .replaceAll(RegExp('[àáảãạăằắẳẵặâầấẩẫậ]'), 'a')
      .replaceAll(RegExp('[èéẻẽẹêầếểễệ]'), 'e')
      .replaceAll(RegExp('[ìíỉĩị]'), 'i')
      .replaceAll(RegExp('[òóỏõọôồốổỗộơờớởỡợ]'), 'o')
      .replaceAll(RegExp('[ùúủũụưừứửữự]'), 'u')
      .replaceAll(RegExp('[ỳýỷỹỵ]'), 'y')
      .replaceAll(RegExp('đ'), 'd')
      .replaceAll(RegExp('Đ'), 'D')
      .replaceAll(RegExp('[^a-z0-9\\s]'), ' ')
      .replaceAll(RegExp('\\s+'), ' ')
      .trim();
}

/// Xếp hạng độ khớp — số nhỏ = khớp tốt hơn. -1 = không khớp.
int _scoreBank(BankOption option, String query) {
  final code = _normalizeBankText(option.code);
  final name = _normalizeBankText(option.name);
  final value = _normalizeBankText(option.value);
  if (code == query) return 0;
  if (code.startsWith(query)) return 1;
  if (name == query) return 2;
  if (name.startsWith(query)) return 3;
  if (name.contains(query)) return 4;
  if (value.contains(query)) return 5;
  return -1;
}

/// Ô chọn ngân hàng có tìm kiếm.
class BankPicker extends StatelessWidget {
  /// Tên ngân hàng đầy đủ đang chọn (gửi lên backend).
  final String value;

  /// Nhận tên ngân hàng đầy đủ mới được chọn.
  final ValueChanged<String> onChanged;

  /// Nhãn của lựa chọn "Khác".
  final String otherLabel;

  /// Chữ gợi ý trong ô.
  final String hintText;

  /// Nhãn A11y của ô.
  final String? ariaLabel;

  const BankPicker({
    super.key,
    required this.value,
    required this.onChanged,
    required this.otherLabel,
    required this.hintText,
    this.ariaLabel,
  });

  /// Nhãn hiển thị của một ngân hàng — "VCB · Vietcombank".
  /// Lựa chọn "Khác" hiển thị bằng nhãn riêng (VD: "Khác (ghi rõ tên ngân hàng)").
  static String labelOf(BankOption option, String otherLabel) =>
      option.code == kOtherBankOption.code ? otherLabel : '${option.code} · ${option.name}';

  @override
  Widget build(BuildContext context) {
    // Entry khớp với giá trị hiện tại (để hiển thị lại khi widget được dựng lại).
    String? initial;
    for (final o in kBankDropdownOptions) {
      if (o.value == value) {
        initial = o.value;
        break;
      }
    }

    return DropdownMenu<String>(
      // Key đổi theo giá trị ⇒ khi reset form, ô hiển thị trở về trống.
      key: ValueKey<String>(value),
      initialSelection: initial,
      enableFilter: true,
      enableSearch: true,
      requestFocusOnTap: true,
      expandedInsets: EdgeInsets.zero,
      label: ariaLabel == null ? null : Text(ariaLabel!),
      hintText: hintText,
      textStyle: const TextStyle(fontSize: 13),
      // Lọc + xếp hạng: mã khớp đứng trước (gõ "V" ⇒ "VCB" ở đầu).
      filterCallback: (entries, query) {
        final q = _normalizeBankText(query);
        if (q.isEmpty) return entries;
        final scored = <(DropdownMenuEntry<String>, int)>[];
        for (final entry in entries) {
          final option = kBankDropdownOptions.firstWhere(
            (o) => o.value == entry.value,
            orElse: () => kOtherBankOption,
          );
          final score = _scoreBank(option, q);
          if (score >= 0) scored.add((entry, score));
        }
        scored.sort((a, b) => a.$2.compareTo(b.$2));
        return scored.map((row) => row.$1).toList();
      },
      onSelected: (v) => onChanged(v ?? ''),
      dropdownMenuEntries: [
        for (final o in kBankDropdownOptions)
          DropdownMenuEntry<String>(
            value: o.value,
            label: labelOf(o, otherLabel),
          ),
      ],
    );
  }
}
