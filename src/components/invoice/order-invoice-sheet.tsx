import { RugBorder, RugMedallion } from "@/components/invoice/rug-ornament";
import { INVOICE_STATE_LABELS, type InvoiceState, type OrderInvoice } from "@/lib/orders/invoice";
import { formatNumber, formatToman, toPersianDigits } from "@/lib/utils/format";
import styles from "./order-invoice-sheet.module.css";

const STATE_CLASS: Record<InvoiceState, string> = {
  paid: styles.good,
  partial: styles.warn,
  unpaid: styles.warn,
  cancelled: styles.bad,
  returned: styles.bad,
};

const CLOSED_NOTE: Partial<Record<InvoiceState, string>> = {
  cancelled: "این سفارش لغو شده است و این برگه سند خرید نیست.",
  returned: "کالای این سفارش مرجوع شده است.",
};

/** «تحویل‌گیرنده، تلفن، …»؛ مقدار خالی نمایش داده نمی‌شود. */
function Field({ label, children, ltr }: { label: string; children: React.ReactNode; ltr?: boolean }) {
  return (
    <p className={styles.field}>
      <span>{label}</span>
      <b dir={ltr ? "ltr" : undefined}>{children}</b>
    </p>
  );
}

/**
 * فاکتور چاپی A5 عمودی (FIX-060)، مشترک بین حساب مشتری و پنل.
 *
 * حاشیه کاغذ صفر است تا مرورگر آدرس و تاریخ خودش را روی برگه چاپ نکند؛ به جای
 * آن، سر و ته یک جدول بیرونی در هر صفحه تکرار می‌شوند و حاشیه را می‌سازند.
 */
export function OrderInvoiceSheet({ invoice }: { invoice: OrderInvoice }) {
  const { seller, recipient } = invoice;
  const closedNote = CLOSED_NOTE[invoice.state];

  return (
    <article className={styles.sheet} aria-label={`فاکتور سفارش ${toPersianDigits(invoice.orderNumber)}`}>
      {/* داخل خود صفحه است، نه فایل CSS، تا با رفتن از این صفحه اندازه کاغذ بقیه سایت عوض نشود. */}
      <style>{"@page { size: A5 portrait; margin: 0; }"}</style>

      <RugMedallion className={styles.watermark} />

      <table className={styles.frame} role="presentation">
        <thead>
          <tr>
            <td>
              <div className={styles.border}>
                <RugBorder id="invoice-rug-top" />
              </div>
            </td>
          </tr>
        </thead>
        <tfoot>
          <tr>
            <td>
              <div className={styles.footerSpace} />
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td className={styles.body}>
              <header className={styles.header}>
                <div className={styles.brand}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- باید قبل از چاپ حتماً بارگذاری شده باشد */}
                  <img src="/icons/icon-512.png?v=3" alt="" />
                  <div>
                    <p className={styles.brandName}>فرش سَقَطچی</p>
                    <p className={styles.slogan}>خونه با فرش، خونه میشه!</p>
                  </div>
                </div>
                <div className={styles.heading}>
                  <h1>فاکتور فروش</h1>
                  <p>
                    شماره <b>{toPersianDigits(invoice.orderNumber)}</b>
                    <i />
                    تاریخ <b>{invoice.date}</b>
                  </p>
                </div>
              </header>

              <section className={styles.parties}>
                <div>
                  <h2>فروشنده</h2>
                  <Field label="فروشگاه">فرش سَقَطچی</Field>
                  {seller.phones.length > 0 ? (
                    <Field label="تلفن" ltr>
                      {seller.phones.map(toPersianDigits).join("  -  ")}
                    </Field>
                  ) : null}
                  {seller.address ? <Field label="نشانی">{toPersianDigits(seller.address)}</Field> : null}
                </div>
                <div>
                  <h2>خریدار</h2>
                  {invoice.buyerName ? <Field label="نام">{invoice.buyerName}</Field> : null}
                  <Field label={invoice.buyerName ? "گیرنده" : "نام"}>{recipient.name}</Field>
                  <Field label="تلفن" ltr>
                    {toPersianDigits(recipient.phone)}
                  </Field>
                  <Field label="نشانی">{toPersianDigits(recipient.address)}</Field>
                  {recipient.postalCode ? (
                    <Field label="کد پستی" ltr>
                      {toPersianDigits(recipient.postalCode)}
                    </Field>
                  ) : null}
                </div>
              </section>

              <table className={styles.items}>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>شرح کالا</th>
                    <th>تعداد</th>
                    <th>قیمت واحد</th>
                    <th>
                      جمع <small>(تومان)</small>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((item, index) => (
                    <tr key={index}>
                      <td>{toPersianDigits(index + 1)}</td>
                      <td>
                        <b>{toPersianDigits(item.title)}</b>
                        {item.details ? <span>{item.details}</span> : null}
                      </td>
                      <td>{formatNumber(item.quantity)}</td>
                      <td>{formatNumber(item.unitPrice)}</td>
                      <td>{formatNumber(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <section className={styles.summary}>
                <div className={styles.payment}>
                  <p className={`${styles.stamp} ${STATE_CLASS[invoice.state]}`}>
                    {INVOICE_STATE_LABELS[invoice.state]}
                  </p>
                  {closedNote ? <p className={styles.note}>{closedNote}</p> : null}
                  {invoice.payments.map((payment, index) => (
                    <p key={index} className={styles.paymentRow}>
                      <span>
                        {payment.label}
                        {payment.refId ? <small>کد پیگیری {toPersianDigits(payment.refId)}</small> : null}
                      </span>
                      <b>{formatToman(payment.amount)}</b>
                    </p>
                  ))}
                  {invoice.state === "partial" || invoice.state === "unpaid" ? (
                    <p className={`${styles.paymentRow} ${styles.due}`}>
                      <span>مانده قابل پرداخت</span>
                      <b>{formatToman(invoice.remainingAmount)}</b>
                    </p>
                  ) : null}
                </div>

                <div className={styles.totals}>
                  <p>
                    <span>جمع کالاها ({formatNumber(invoice.totalQuantity)} عدد)</span>
                    <b>{formatToman(invoice.subtotal)}</b>
                  </p>
                  {invoice.discount ? (
                    <p className={styles.saving}>
                      <span>{invoice.discount.label}</span>
                      <b>{formatToman(invoice.discount.amount)}</b>
                    </p>
                  ) : null}
                  <p className={invoice.shipping.isFree ? styles.saving : undefined}>
                    <span>هزینه ارسال</span>
                    <b>{invoice.shipping.text}</b>
                  </p>
                  <p className={styles.grand}>
                    <span>مبلغ کل</span>
                    <b>{formatToman(invoice.totalAmount)}</b>
                  </p>
                </div>

                <p className={styles.words}>
                  <span>مبلغ به حروف:</span> {invoice.totalInWords}
                </p>
              </section>

              <section className={styles.signatures}>
                <p>مهر و امضای فروشنده</p>
                <p>امضای خریدار</p>
              </section>
            </td>
          </tr>
        </tbody>
      </table>

      <footer className={styles.footer}>
        <p>
          <span>از اعتماد و خرید شما سپاسگزاریم</span>
          <span>فاکتور {toPersianDigits(invoice.orderNumber)}</span>
          <b dir="ltr">saghatchi.ir</b>
        </p>
        <div>
          <RugBorder id="invoice-rug-bottom" />
        </div>
      </footer>
    </article>
  );
}
