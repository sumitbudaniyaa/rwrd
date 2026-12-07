import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, PrinterIcon, ReceiptDollarIcon } from '@hugeicons/core-free-icons';
import {
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderPaymentProvider,
} from '@tiptable/shared';

export type ReceiptPrintMode = 'bill' | 'kot';

interface PrintableReceiptViewProps {
  order: OrderDTO | null;
  restaurantName: string;
  initialMode?: ReceiptPrintMode;
  onClose: () => void;
}

const PROVIDER_LABELS: Record<OrderPaymentProvider, string> = {
  counter_cash: 'Cash',
  counter_upi: 'Counter UPI',
  counter_card: 'Card POS',
  razorpay: 'Razorpay Online',
};

export const PrintableReceiptView: React.FC<PrintableReceiptViewProps> = ({
  order,
  restaurantName,
  initialMode = 'bill',
  onClose,
}) => {
  const [mode, setMode] = useState<ReceiptPrintMode>(initialMode);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>('all');

  useEffect(() => {
    setMode(initialMode);
    setSelectedPaymentId('all');
  }, [initialMode, order?.id]);

  useEffect(() => {
    if (!order || typeof document === 'undefined') return;
    document.body.classList.add('has-print-sheet');
    return () => {
      document.body.classList.remove('has-print-sheet');
    };
  }, [order]);

  if (!order) return null;

  const capturedPayments = order.payments.filter((p) => p.status === 'captured');
  const { paidPaise, remainingPaise } = computeOrderPaymentBalances(
    order.totalPaise,
    order.payments,
  );
  const paidAmount = order.paidPaise ?? paidPaise;
  const remainingAmount = order.remainingPaise ?? remainingPaise;

  const focusedPayment =
    selectedPaymentId !== 'all'
      ? (capturedPayments.find((p) => p.id === selectedPaymentId) ?? null)
      : null;

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const placedTimestamp = new Date(order.createdAt).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const locationLabel = order.tableNumber
    ? `Table ${order.tableNumber}`
    : order.tokenNumber
      ? `Takeaway · Token ${order.tokenNumber}`
      : 'Takeaway Counter';

  const sheetContent = (
    <div
      data-print-sheet-portal="true"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/45 backdrop-blur-sm p-4 print:static print:inset-auto print:bg-white print:p-0 print:block"
      role="dialog"
      aria-modal="true"
      aria-label={`Printable ${mode === 'kot' ? 'KOT slip' : 'GST receipt'} for ${order.orderNumber}`}
    >
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden print:border-0 print:shadow-none print:max-w-none print:max-h-none print:rounded-none">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('bill')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'bill' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
              }`}
            >
              GST Tax Receipt
            </button>
            <button
              type="button"
              onClick={() => setMode('kot')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'kot' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
              }`}
            >
              Kitchen KOT Slip
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview"
            className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        {mode === 'bill' && capturedPayments.length > 1 && (
          <div className="px-4 py-2 bg-stone-50 border-b border-stone-200 flex items-center gap-2 overflow-x-auto print:hidden">
            <span className="text-[11px] font-semibold text-stone-500 shrink-0">Print Scope:</span>
            <button
              type="button"
              onClick={() => setSelectedPaymentId('all')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap border ${
                selectedPaymentId === 'all'
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200'
              }`}
            >
              Full Bill
            </button>
            {capturedPayments.map((payment, index) => (
              <button
                key={payment.id}
                type="button"
                onClick={() => setSelectedPaymentId(payment.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap border ${
                  selectedPaymentId === payment.id
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-white text-stone-700 border-stone-200'
                }`}
              >
                {payment.splitLabel || `Share ${index + 1}`} ({formatPaiseInr(payment.amountPaise)})
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 bg-stone-100/70 flex justify-center print:p-0 print:bg-white print:overflow-visible">
          <div className="receipt-print-sheet w-full max-w-[320px] bg-white border border-stone-200 rounded-xl p-4 font-mono text-xs text-stone-900 space-y-3 shadow-sm print:border-0 print:shadow-none print:rounded-none print:w-[74mm] print:p-1">
            <div className="text-center border-b border-dashed border-stone-300 pb-3 space-y-1">
              <p className="text-sm font-bold tracking-tight uppercase">{restaurantName}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider">
                {mode === 'kot'
                  ? 'Kitchen Order Ticket (KOT)'
                  : focusedPayment
                    ? `Split Tax Receipt · ${focusedPayment.splitLabel || 'Share'}`
                    : 'GST Tax Invoice'}
              </p>
              {order.tokenNumber && (
                <p className="inline-block mt-1 px-2.5 py-0.5 border border-stone-900 rounded font-bold text-sm tracking-wide">
                  TOKEN: {order.tokenNumber}
                </p>
              )}
            </div>

            <div className="space-y-1 text-[11px] border-b border-dashed border-stone-300 pb-2.5">
              <div className="flex justify-between">
                <span>Order #</span>
                <span className="font-bold">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>Service</span>
                <span className="font-semibold">{locationLabel}</span>
              </div>
              {order.guestName && (
                <div className="flex justify-between">
                  <span>Guest</span>
                  <span>{order.guestName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Date</span>
                <span>{placedTimestamp}</span>
              </div>
            </div>

            {mode === 'kot' ? (
              <div className="space-y-2 border-b border-dashed border-stone-300 pb-3">
                <div className="flex justify-between text-[10px] font-bold uppercase text-stone-500">
                  <span>Qty · Dish</span>
                  <span>Status</span>
                </div>
                {order.items.map((item) => (
                  <div key={item.id} className="space-y-0.5">
                    <div className="flex justify-between items-start gap-2 font-bold text-xs">
                      <span>
                        {item.quantity} x {item.itemName}
                      </span>
                      <span className="uppercase text-[10px]">{item.kitchenStatus}</span>
                    </div>
                    {item.selectedModifiers.length > 0 && (
                      <p className="pl-3 text-[10px] text-stone-600">
                        + {item.selectedModifiers.map((m) => m.optionName).join(', ')}
                      </p>
                    )}
                    {item.specialInstructions && (
                      <p className="pl-3 text-[10px] italic text-stone-700">
                        Note: {item.specialInstructions}
                      </p>
                    )}
                  </div>
                ))}
                {order.guestNotes && (
                  <p className="pt-1 text-[11px] font-semibold">Order Note: {order.guestNotes}</p>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-1.5 border-b border-dashed border-stone-300 pb-3">
                  <div className="flex justify-between text-[10px] font-bold uppercase text-stone-500">
                    <span>Item</span>
                    <span>Amount</span>
                  </div>
                  {order.items.map((item) => (
                    <div key={item.id} className="space-y-0.5">
                      <div className="flex justify-between gap-2">
                        <span>
                          {item.quantity} x {item.itemName}
                        </span>
                        <span className="font-semibold shrink-0">
                          {formatPaiseInr(item.lineTotalPaise)}
                        </span>
                      </div>
                      {item.selectedModifiers.length > 0 && (
                        <p className="pl-3 text-[10px] text-stone-500">
                          + {item.selectedModifiers.map((m) => m.optionName).join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-1 text-[11px] border-b border-dashed border-stone-300 pb-2.5">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatPaiseInr(order.subtotalPaise)}</span>
                  </div>
                  {order.discountPaise > 0 && (
                    <div className="flex justify-between">
                      <span>Loyalty Discount</span>
                      <span>-{formatPaiseInr(order.discountPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>CGST ({(order.gstRateBps / 200).toFixed(1)}%)</span>
                    <span>{formatPaiseInr(order.cgstPaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SGST ({(order.gstRateBps / 200).toFixed(1)}%)</span>
                    <span>{formatPaiseInr(order.sgstPaise)}</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold pt-1 border-t border-stone-200">
                    <span>INVOICE TOTAL</span>
                    <span>{formatPaiseInr(order.totalPaise)}</span>
                  </div>
                </div>

                <div className="space-y-1.5 text-[11px] border-b border-dashed border-stone-300 pb-2.5">
                  <p className="font-bold uppercase text-[10px] text-stone-500">
                    {focusedPayment ? 'Selected Split Share' : 'Payments Captured'}
                  </p>
                  {focusedPayment ? (
                    <div className="space-y-1">
                      <div className="flex justify-between font-bold">
                        <span>
                          {focusedPayment.splitLabel || 'Split Share'} (
                          {PROVIDER_LABELS[focusedPayment.provider]})
                        </span>
                        <span>{formatPaiseInr(focusedPayment.amountPaise)}</span>
                      </div>
                      {focusedPayment.splitItems && focusedPayment.splitItems.length > 0 && (
                        <div className="pl-2 text-[10px] text-stone-600 space-y-0.5">
                          {focusedPayment.splitItems.map((si) => (
                            <div key={`${focusedPayment.id}-${si.orderItemId}`}>
                              • {si.quantity}x {si.itemName}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : capturedPayments.length === 0 ? (
                    <div className="flex justify-between text-stone-600">
                      <span>Status</span>
                      <span className="font-semibold uppercase">Unpaid</span>
                    </div>
                  ) : (
                    capturedPayments.map((payment, index) => (
                      <div key={payment.id} className="space-y-0.5">
                        <div className="flex justify-between">
                          <span>
                            {payment.splitLabel || `Share ${index + 1}`} (
                            {PROVIDER_LABELS[payment.provider]})
                          </span>
                          <span className="font-semibold">
                            {formatPaiseInr(payment.amountPaise)}
                          </span>
                        </div>
                        {payment.splitItems && payment.splitItems.length > 0 && (
                          <p className="pl-2 text-[10px] text-stone-500">
                            Items:{' '}
                            {payment.splitItems
                              .map((si) => `${si.quantity}x ${si.itemName}`)
                              .join(', ')}
                          </p>
                        )}
                      </div>
                    ))
                  )}

                  <div className="flex justify-between font-semibold pt-1 border-t border-stone-200">
                    <span>Paid to Date</span>
                    <span>{formatPaiseInr(paidAmount)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Balance Due</span>
                    <span>{formatPaiseInr(remainingAmount)}</span>
                  </div>
                </div>
              </>
            )}

            <div className="text-center text-[10px] text-stone-500 pt-1 space-y-0.5">
              <p>Thank you for dining with {restaurantName}!</p>
              <p>Powered by glup Hospitality</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-stone-200 bg-white flex items-center justify-between gap-2 print:hidden">
          <div className="inline-flex items-center gap-1.5 text-xs text-stone-500">
            <HugeiconsIcon icon={ReceiptDollarIcon} size={15} strokeWidth={1.5} />
            <span>80mm thermal formatted</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800"
            >
              <HugeiconsIcon icon={PrinterIcon} size={15} strokeWidth={1.5} />
              Print {mode === 'kot' ? 'KOT' : 'Receipt'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return sheetContent;
  }

  return createPortal(sheetContent, document.body);
};
