/** Bilingual letterhead print templates. Data shapes match the service responses. */
import { amountInWords, formatDate, formatMoney } from '@microflow/core';
import { esc, wrap, type Letterhead } from './print';

const m = (p: number | null | undefined) => formatMoney(p ?? 0);
const d = (s: string | null | undefined) => (s ? formatDate(s) : '—');
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function receiptHtml(r: Any, lh: Letterhead, footer: string) {
  const items = (r.items as Any[]).map((i) => `<tr><td>${esc(i.label)}<br><span style="color:#777">${esc(i.label_bn)} · ${esc(i.detail)}</span></td><td class="n">${m(i.amount)}</td></tr>`).join('');
  return wrap(`
    <div style="text-align:center"><span class="badge">MONEY RECEIPT · টাকা প্রাপ্তির রসিদ</span></div>
    <table style="margin-top:8px">
      <tr><td>Receipt / রসিদ নং</td><td class="n"><b>${esc(r.receiptNo)}</b></td></tr>
      <tr><td>Date / তারিখ</td><td class="n">${d(r.date)} ${new Date(r.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</td></tr>
      <tr><td>Member / সদস্য</td><td class="n">${esc(r.member.name)}<br>${esc(r.member.name_bn ?? '')}</td></tr>
      <tr><td>Member no</td><td class="n">${esc(r.member.member_no)}</td></tr>
      <tr><td>Samity / সমিতি</td><td class="n">${esc(r.samity?.name ?? '')}</td></tr>
      <tr><td>Branch / শাখা</td><td class="n">${esc(r.branch.name)}</td></tr>
    </table>
    <hr><table>${items}</table><hr>
    <table><tr><td class="tot">TOTAL / মোট</td><td class="n tot">${m(r.total)}</td></tr></table>
    <div class="words">${esc(r.wordsEn)}</div><div class="words">${esc(r.wordsBn)}</div>
    <table style="margin-top:8px"><tr><td>Method</td><td class="n">${esc(String(r.method).toUpperCase())}${r.txnRef ? ' · ' + esc(r.txnRef) : ''}</td></tr>
    ${r.loanOutstanding !== null ? `<tr><td>Loan balance / ঋণ স্থিতি</td><td class="n">${m(r.loanOutstanding)}</td></tr>` : ''}
    <tr><td>Collected by</td><td class="n">${esc(r.collector?.full_name ?? '')}</td></tr>
    ${r.gps ? `<tr><td>GPS</td><td class="n">${Number(r.gps.lat).toFixed(5)}, ${Number(r.gps.lng).toFixed(5)}</td></tr>` : ''}</table>
    <p style="text-align:center;color:#555;margin-top:12px">${esc(footer)}</p>`, lh, { title: `Receipt ${r.receiptNo}`, paper: '80mm 200mm', receipt: true });
}

export function voucherHtml(v: Any, lines: Any[], lh: Letterhead) {
  const titles: Record<string, string> = { RV: 'RECEIPT VOUCHER · প্রাপ্তি ভাউচার', PV: 'PAYMENT VOUCHER · প্রদান ভাউচার', JV: 'JOURNAL VOUCHER · জাবেদা ভাউচার', CV: 'CONTRA VOUCHER · কন্ট্রা ভাউচার' };
  const dr = lines.reduce((s, l) => s + l.debit, 0);
  return wrap(`
    <h2>${titles[v.type] ?? v.type}</h2>
    <div class="meta"><div><span>Voucher no:</span> <b>${esc(v.voucher_no)}</b></div><div><span>Date:</span> ${d(v.voucher_date)}</div><div><span>Branch:</span> ${esc(v.branch)}</div><div><span>Fund:</span> ${esc(v.fund ?? 'General')}</div>
    ${v.method ? `<div><span>Method:</span> ${esc(v.method)} ${esc(v.txn_ref ?? '')}</div>` : ''}<div><span>Status:</span> ${esc(v.status)}</div></div>
    <table><thead><tr><th>Code</th><th>Account head</th><th class="n">Debit</th><th class="n">Credit</th></tr></thead>
    <tbody>${lines.map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.name)}${l.name_bn ? `<br><span style="color:#777">${esc(l.name_bn)}</span>` : ''}</td><td class="n">${l.debit ? m(l.debit) : ''}</td><td class="n">${l.credit ? m(l.credit) : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td></td><td>Total</td><td class="n">${m(dr)}</td><td class="n">${m(dr)}</td></tr></tfoot></table>
    <p><b>Narration:</b> ${esc(v.narration)}</p><div class="words">${esc(amountInWords(dr))}</div><div class="words">${esc(amountInWords(dr, 'bn'))}</div>
    <div class="sig"><div>Prepared by<br>${esc(v.posted_by ?? '')}</div><div>Checked by</div><div>Approved by</div></div>`, lh, { title: `Voucher ${v.voucher_no}` });
}

export function loanStatementHtml(x: Any, lh: Letterhead, bn = false) {
  const l = x.loan;
  const L = (en: string, b: string) => (bn ? `${b} / ${en}` : en);
  return wrap(`
    <h2>${L('Loan Statement', 'ঋণ বিবরণী')} – ${esc(l.loan_no)}</h2>
    <div class="meta"><div><span>${L('Member', 'সদস্য')}:</span> <b>${esc(x.member.name)}</b> (${esc(x.member.member_no)})</div><div><span>${L('Samity', 'সমিতি')}:</span> ${esc(x.samity.name)}</div>
    <div><span>${L('Product', 'পণ্য')}:</span> ${esc(x.product.name)}</div><div><span>${L('Cycle', 'চক্র')}:</span> ${l.cycle}</div>
    <div><span>${L('Principal', 'আসল')}:</span> ${m(l.principal)}</div><div><span>${L('Service charge', 'সার্ভিস চার্জ')}:</span> ${m(l.interest_total)} (${l.rate_bp / 100}% ${esc(l.interest_method)})</div>
    <div><span>${L('Disbursed', 'বিতরণ')}:</span> ${d(l.disbursed_on)}</div><div><span>${L('Maturity', 'মেয়াদ')}:</span> ${d(l.maturity_on)}</div>
    <div><span>${L('Outstanding', 'স্থিতি')}:</span> <b>${m(l.outstanding_principal + l.outstanding_interest)}</b></div><div><span>${L('Overdue', 'বকেয়া')}:</span> ${m(l.overdue_amount)} (${l.days_overdue} days)</div></div>
    <h3>${L('Repayment schedule', 'কিস্তির তালিকা')}</h3>
    <table><thead><tr><th>#</th><th>${L('Due date', 'তারিখ')}</th><th class="n">${L('Principal', 'আসল')}</th><th class="n">${L('Service charge', 'সার্ভিস চার্জ')}</th><th class="n">${L('Total', 'মোট')}</th><th class="n">${L('Paid', 'পরিশোধ')}</th><th>${L('Status', 'অবস্থা')}</th></tr></thead>
    <tbody>${(x.schedule as Any[]).map((s) => `<tr><td>${s.installment_no}</td><td>${d(s.due_date)}</td><td class="n">${m(s.principal_due)}</td><td class="n">${m(s.interest_due)}</td><td class="n">${m(s.total_due)}</td><td class="n">${m(s.principal_paid + s.interest_paid)}</td><td>${esc(s.status)}</td></tr>`).join('')}</tbody></table>
    <h3>${L('Payments', 'পরিশোধ')}</h3>
    <table><thead><tr><th>${L('Date', 'তারিখ')}</th><th>${L('Receipt', 'রসিদ')}</th><th>${L('Method', 'মাধ্যম')}</th><th class="n">${L('Principal', 'আসল')}</th><th class="n">${L('Service charge', 'সার্ভিস চার্জ')}</th><th class="n">${L('Amount', 'পরিমাণ')}</th></tr></thead>
    <tbody>${(x.payments as Any[]).filter((p) => !p.reversed).map((p) => `<tr><td>${d(p.paid_on)}</td><td>${esc(p.receipt_no)}</td><td>${esc(p.method)}</td><td class="n">${m(p.principal)}</td><td class="n">${m(p.interest)}</td><td class="n">${m(p.amount)}</td></tr>`).join('')}</tbody></table>`, lh, { title: `Loan statement ${l.loan_no}` });
}

export function loanAgreementHtml(x: Any, lh: Letterhead) {
  const l = x.loan;
  const amt = l.approved_amount ?? l.applied_amount;
  return wrap(`
    <h2 style="text-align:center">LOAN AGREEMENT · ঋণ চুক্তিপত্র</h2>
    <p>This agreement is made on <b>${d(l.disbursed_on ?? l.approved_on ?? l.applied_on)}</b> between <b>${esc(lh.name)}</b> ("the Organization") and <b>${esc(x.member.name)}</b>, ${esc(x.member.guardian_name ?? '')}'s wife/daughter, of village ${esc(x.member.village ?? '')}, member no ${esc(x.member.member_no)} of ${esc(x.samity.name)} ("the Borrower").</p>
    <p>১. সংস্থা সদস্যকে <b>${m(amt)}</b> (${esc(amountInWords(amt, 'bn'))}) ঋণ প্রদান করছে, যা ${esc(x.product.name)} কর্মসূচির আওতায় ${l.installment_count}টি ${l.frequency === 'weekly' ? 'সাপ্তাহিক' : l.frequency === 'monthly' ? 'মাসিক' : 'পাক্ষিক'} কিস্তিতে পরিশোধযোগ্য।</p>
    <p>2. The loan carries a service charge of ${l.rate_bp / 100}% per annum on a ${l.interest_method === 'flat' ? 'flat' : 'declining balance'} basis in line with MRA regulations. Installment: <b>${m(l.installment_amount)}</b>.</p>
    <p>3. Purpose of the loan: ${esc(l.purpose ?? '')}. The borrower will use the money only for this purpose and attend weekly samity meetings.</p>
    <p>৪. কিস্তি খেলাপি হলে সংস্থা সমিতির নিয়ম অনুযায়ী ব্যবস্থা নিতে পারবে। সঞ্চয় ও বীমা তহবিল নিয়মানুযায়ী সমন্বয়যোগ্য।</p>
    <p>5. Guarantor: ${esc(l.guarantor_name ?? '—')}. Nominee: as per membership record.</p>
    <div class="sig"><div>Borrower / ঋণগ্রহীতা</div><div>Guarantor / জামিনদার</div><div>Branch Manager / শাখা ব্যবস্থাপক</div></div>`, lh, { title: `Loan agreement ${l.loan_no}` });
}

export function passbookHtml(x: Any, lh: Letterhead) {
  const a = x.account;
  return wrap(`
    <h2>SAVINGS PASSBOOK · সঞ্চয় পাসবই</h2>
    <div class="meta"><div><span>Account:</span> <b>${esc(a.account_no)}</b></div><div><span>Product:</span> ${esc(a.product)}</div><div><span>Member:</span> ${esc(a.member)} (${esc(a.member_no)})</div><div><span>Samity:</span> ${esc(a.samity)}</div><div><span>Opened:</span> ${d(a.opened_on)}</div><div><span>Balance:</span> <b>${m(a.balance)}</b></div></div>
    <table><thead><tr><th>Date</th><th>Receipt</th><th>Particulars</th><th class="n">Deposit</th><th class="n">Withdrawal</th><th class="n">Balance</th></tr></thead>
    <tbody>${[...(x.txns as Any[])].filter((t) => t.status === 'posted').reverse().map((t) => `<tr><td>${d(t.txn_date)}</td><td>${esc(t.receipt_no)}</td><td>${esc(t.note ?? t.type)}</td><td class="n">${t.type === 'deposit' || t.type === 'interest' ? m(t.amount) : ''}</td><td class="n">${t.type === 'withdrawal' || t.type === 'closure' ? m(t.amount) : ''}</td><td class="n">${m(t.balance_after)}</td></tr>`).join('')}</tbody></table>`, lh, { title: `Passbook ${a.account_no}` });
}

export function payslipHtml(s: Any, month: string, lh: Letterhead) {
  const row = (k: string, v: number) => `<tr><td>${k}</td><td class="n">${m(v)}</td></tr>`;
  return wrap(`
    <h2>PAYSLIP · বেতন স্লিপ – ${esc(month)}</h2>
    <div class="meta"><div><span>Name:</span> <b>${esc(s.name)}</b></div><div><span>ID:</span> ${esc(s.staff_no)}</div><div><span>Designation:</span> ${esc(s.designation)}</div><div><span>Posting:</span> ${esc(s.unit)}</div><div><span>Present days:</span> ${s.present_days}</div><div><span>Bank A/C:</span> ${esc(s.bank_account ?? '')}</div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
    <table><thead><tr><th>Earnings</th><th class="n">Amount</th></tr></thead>${row('Basic', s.basic)}${row('House rent', s.house_rent)}${row('Medical', s.medical)}${row('Conveyance', s.conveyance)}${row('Incentive', s.incentive)}<tfoot><tr><td>Gross</td><td class="n">${m(s.gross)}</td></tr></tfoot></table>
    <table><thead><tr><th>Deductions</th><th class="n">Amount</th></tr></thead>${row('Provident fund', s.pf)}${row('Tax (TDS)', s.tax)}${row('Advance recovery', s.advance_deduction)}${row('Absence / other', s.other_deduction)}<tfoot><tr><td>Total</td><td class="n">${m(s.gross - s.net)}</td></tr></tfoot></table></div>
    <p class="tot" style="margin-top:12px">Net pay: ${m(s.net)}</p><div class="words">${esc(amountInWords(s.net))}</div>
    <div class="sig"><div>Employee</div><div>Accounts</div><div>Authorised</div></div>`, lh, { title: `Payslip ${s.staff_no} ${month}` });
}

export function donorReportHtml(r: Any, lh: Letterhead) {
  const p = r.project;
  return wrap(`
    <h2>Donor Report – ${esc(p.name)}</h2>
    <div class="meta"><div><span>Donor:</span> <b>${esc(p.donor)}</b></div><div><span>Agreement:</span> ${esc(p.agreement_no ?? '')}</div><div><span>Project period:</span> ${d(p.start_on)} – ${d(p.end_on)}</div><div><span>Reporting period:</span> ${d(r.from)} – ${d(r.to)}</div><div><span>Districts:</span> ${esc(p.districts ?? '')}</div><div><span>Sector:</span> ${esc(p.sector ?? '')}</div></div>
    <div class="kpis"><div>Budget<b>${m(r.totals.budget)}</b></div><div>Grant received<b>${m(r.totals.received)}</b></div><div>Spent (cumulative)<b>${m(r.totals.cumulative)}</b></div><div>Utilization<b>${r.totals.budget ? ((r.totals.cumulative / r.totals.budget) * 100).toFixed(1) : 0}%</b></div></div>
    <h3>1. Financial report – budget vs actual</h3>
    <table><thead><tr><th>Line</th><th>Budget head</th><th class="n">Budget</th><th class="n">This period</th><th class="n">Cumulative</th><th class="n">Balance</th><th class="n">Util.</th></tr></thead>
    <tbody>${(r.byLine as Any[]).map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.name)}</td><td class="n">${m(l.budget)}</td><td class="n">${m(l.period)}</td><td class="n">${m(l.cumulative)}</td><td class="n">${m(l.balance)}</td><td class="n">${(l.utilization * 100).toFixed(1)}%</td></tr>`).join('')}</tbody>
    <tfoot><tr><td></td><td>Total</td><td class="n">${m(r.totals.budget)}</td><td class="n">${m(r.totals.period)}</td><td class="n">${m(r.totals.cumulative)}</td><td class="n">${m(r.totals.budget - r.totals.cumulative)}</td><td></td></tr></tfoot></table>
    <h3>2. Beneficiaries</h3>
    <p>Total beneficiaries: <b>${r.beneficiaries.total}</b> (female ${r.beneficiaries.female}, male ${r.beneficiaries.male}).</p>
    <table><thead><tr><th>District</th><th class="n">Beneficiaries</th></tr></thead><tbody>${(r.beneficiaries.byDistrict as Any[]).map((b) => `<tr><td>${esc(b.district)}</td><td class="n">${b.n}</td></tr>`).join('')}</tbody></table>
    <h3>3. Indicators – target vs achievement</h3>
    <table><thead><tr><th>Indicator</th><th class="n">Target</th><th class="n">Achieved</th><th class="n">%</th></tr></thead><tbody>${(r.indicators as Any[]).map((i) => `<tr><td>${esc(i.name)}</td><td class="n">${i.target} ${esc(i.unit ?? '')}</td><td class="n">${i.achieved}</td><td class="n">${((i.achieved / i.target) * 100).toFixed(0)}%</td></tr>`).join('')}</tbody></table>
    <h3>4. Activities in the period</h3>
    <table><thead><tr><th>Date</th><th>Activity</th><th>Location</th><th class="n">Female</th><th class="n">Male</th></tr></thead><tbody>${(r.activities as Any[]).map((a) => `<tr><td>${d(a.activity_date)}</td><td>${esc(a.title)}</td><td>${esc(a.location ?? '')}</td><td class="n">${a.participants_female}</td><td class="n">${a.participants_male}</td></tr>`).join('')}</tbody></table>
    <div class="sig"><div>Project Manager</div><div>Finance Manager</div><div>Executive Director</div></div>`, lh, { title: `Donor report ${p.code}` });
}
