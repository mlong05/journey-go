"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import PaginationBar from "@/components/ui/PaginationBar";
import { useProviderProfileContext } from "@/features/providerprofile/hooks/useProviderProfileContext";
import {
  getProviderProfileWallet,
  getProviderProfileWalletTransactions,
} from "@/features/settlement/services/providerRevenueService";
import { formatDateTimeVN, formatVND } from "@/lib/money";
import { PAGE_SIZE } from "@/lib/pagination";

export default function ProviderFinanceWalletPage() {
  const {
    providerProfile,
    providerProfileId,
    loading: loadingProfile,
    error: profileError,
  } = useProviderProfileContext();

  const [wallet, setWallet] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!providerProfileId) {
      if (!loadingProfile) setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [walletData, txData] = await Promise.all([
        getProviderProfileWallet(providerProfileId),
        getProviderProfileWalletTransactions(providerProfileId, { page, size: PAGE_SIZE }),
      ]);
      setWallet(walletData);
      setTransactions(Array.isArray(txData) ? txData : (txData?.content ?? []));
      setTotalPages(txData?.totalPages ?? 0);
      setTotalElements(
        txData?.totalElements ?? (Array.isArray(txData) ? txData.length : 0),
      );
    } catch (err) {
      setError(err?.message || "Không thể tải thông tin ví.");
    } finally {
      setLoading(false);
    }
  }, [providerProfileId, page, loadingProfile]);

  useEffect(() => {
    // Gọi trong IIFE bất đồng bộ ⇒ không `setState` đồng bộ trong effect.
    (async () => {
      await load();
    })();
  }, [load]);

  if (loadingProfile || loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden">
      <div className="shrink-0">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Ví nội bộ</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Số dư phản ánh quyền lợi tài chính đã được ghi nhận, không đồng nghĩa tiền đã
          chuyển vào tài khoản ngân hàng.
        </p>
      </div>

      {(profileError || error) && (
        <div className="shrink-0 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {profileError || error}
        </div>
      )}

      {/* ── Số dư ── */}
      <div className="shrink-0 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 px-5 py-4 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-white/80">
              <Wallet size={15} />
              <span className="text-xs font-medium tracking-wide">
                Số dư hiện tại
              </span>
            </div>
            <p className="mt-1 font-mono text-2xl sm:text-3xl font-bold tabular-nums">
              {formatVND(wallet?.balance)}
            </p>
          </div>
          <p className="text-xs text-white/80">
            {wallet?.providerName || providerProfile?.providerName} · Ví #{wallet?.id ?? "—"}
          </p>
        </div>
      </div>

      {/* ── Lịch sử giao dịch (khóa khung: tiêu đề + phân trang cố định, chỉ bảng tự cuộn) ── */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="shrink-0 border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">Lịch sử giao dịch</h2>
        </div>

        {transactions.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <p className="text-sm text-slate-400">
              Chưa có giao dịch nào trong ví.
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent]">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              {/* Sticky header — tiêu đề cột luôn nhìn thấy khi cuộn danh sách */}
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2.5">Loại</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Thời điểm</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Số tiền</th>
                  <th className="px-4 py-2.5 text-right whitespace-nowrap">Số dư trước</th>
                  <th className="px-5 py-2.5 text-right whitespace-nowrap">Số dư sau</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3">
                      <span className="font-semibold text-slate-800">
                        {transactionLabel(t?.transactionType)}
                      </span>
                      {t?.note && (
                        <p className="mt-0.5 text-xs text-slate-500">{t.note}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums">
                      {formatDateTimeVN(t?.createdAt)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right whitespace-nowrap font-mono font-bold tabular-nums ${
                        t?.direction === "CREDIT" ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      {t?.direction === "CREDIT" ? "+" : "-"}
                      {formatVND(t?.amount)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-mono text-slate-600 tabular-nums">
                      {formatVND(t?.balanceBefore)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap font-mono font-bold text-slate-900 tabular-nums">
                      {formatVND(t?.balanceAfter)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalElements > 0 && (
          <div className="shrink-0">
            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalElements={totalElements}
              unit="giao dịch ví"
              onChange={setPage}
            />
          </div>
        )}
      </section>
    </div>
  );
}

function transactionLabel(type) {
  switch (type) {
    case "SETTLEMENT_CREDIT":
      return "Cộng tiền từ tất toán";
    case "REFUND_ADJUSTMENT":
      return "Điều chỉnh hoàn tiền";
    case "MANUAL_ADJUSTMENT":
      return "Điều chỉnh thủ công";
    default:
      return type ?? "Giao dịch";
  }
}
