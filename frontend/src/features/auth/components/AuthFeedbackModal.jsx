"use client";

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check } from "lucide-react";
import { useT } from "@/i18n";

/**
 * Hộp thông báo đăng nhập / đăng ký thành công: chỉ dấu tích + một dòng "Đăng nhập thành công"
 * (hoặc "Đăng ký thành công") + thanh tiến trình trong lúc chuyển trang.
 */
export default function AuthFeedbackModal({ feedbackModal }) {
  const t = useT();
  if (!feedbackModal?.isOpen) return null;

  const isRegister = feedbackModal.type === "register";

  return (
    <AnimatePresence>
      {feedbackModal.isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 select-none font-jakarta font-sans antialiased"
        >
          {/* Card chính phong cách Thẻ Hành Trình (Journey Pass) tinh gọn */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="max-w-[380px] w-full bg-white rounded-[28px] p-6 sm:p-7 shadow-[0_20px_50px_-15px_rgba(15,23,42,0.28)] border border-emerald-100/90 text-center relative overflow-hidden"
          >
            {/* Huy hiệu Ấn Chỉ Di Sản (Heritage Seal Badge) */}
            <div className="relative mx-auto mb-4 w-20 h-20 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border border-dashed border-emerald-600/35" />

              {/* Vòng nền gradient đôi cao cấp */}
              <motion.div
                initial={{ scale: 0.82, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 to-amber-400 p-0.5 shadow-lg shadow-emerald-900/20 flex items-center justify-center"
              >
                <div className="w-full h-full bg-white rounded-[14px] flex items-center justify-center relative overflow-hidden">
                  <div className="absolute inset-0 bg-emerald-50/60" />
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{
                      delay: 0.08,
                      type: "spring",
                      stiffness: 420,
                      damping: 22,
                    }}
                    className="relative z-10 w-9 h-9 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-sm"
                  >
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  </motion.div>
                </div>
              </motion.div>
            </div>

            {/* Chỉ một dòng thông báo */}
            <h3 role="status" className="relative z-10 text-xl font-extrabold text-slate-900 tracking-tight leading-tight">
              {isRegister ? t("misc.feedback.registerSuccess") : t("misc.feedback.loginSuccess")}
            </h3>

            {/* Thanh tiến trình GPU-composited (scaleX, không gây layout reflow khi trang đích đang nạp) */}
            <div className="mt-5 relative z-10 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.65, ease: "easeOut" }}
                style={{ transformOrigin: "left" }}
                className="h-full w-full bg-gradient-to-r from-emerald-600 to-teal-400 rounded-full"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
