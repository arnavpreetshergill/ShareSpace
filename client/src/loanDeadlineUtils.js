const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WINDOW_MS = 3 * DAY_MS;

// Work from the server's loan state, not client-maintained overdue flags.
export function deadlineAlerts(requests, now = Date.now()) {
  const alerts = [];
  for (const [side, loans] of [['borrower', requests?.outgoing], ['lender', requests?.incoming]]) {
    if (!Array.isArray(loans)) continue;
    for (const loan of loans) {
      if (!loan || !['approved', 'borrowed'].includes(loan.status)) continue;
      const due = new Date(loan.returnDate).getTime();
      if (!Number.isFinite(due) || !loan._id) continue;
      const remaining = due - now;
      // An approved reservation is not an overdue loan until pickup is confirmed.
      if (remaining > WINDOW_MS || (remaining <= 0 && loan.status !== 'borrowed')) continue;
      const stage = remaining > 0 ? 'upcoming' : remaining <= -WINDOW_MS ? 'restricted' : 'overdue';
      const item = loan.item?.title || 'Your item';
      const other = side === 'borrower' ? loan.owner?.name : loan.borrower?.name;
      let heading;
      let message;
      if (remaining > 0) {
        heading = 'Return deadline coming up';
        const duration = remaining < DAY_MS ? `${Math.max(1, Math.ceil(remaining / HOUR_MS))} hour(s)` : `${Math.ceil(remaining / DAY_MS)} day(s)`;
        message = loan.status === 'approved' ? `${item} is reserved, with a return deadline in about ${duration}. Pickup is not yet confirmed.` : side === 'borrower' ? `${item} is due in about ${duration}${other ? `; contact ${other} to arrange its return` : ''}.` : `${item} is due back in about ${duration}${other ? ` from ${other}` : ''}.`;
      } else {
        heading = 'Return overdue';
        const overdue = -remaining;
        const duration = overdue < DAY_MS ? `${Math.max(1, Math.ceil(overdue / HOUR_MS))} hour(s)` : `${Math.ceil(overdue / DAY_MS)} day(s)`;
        message = side === 'borrower' ? `${item} is overdue by about ${duration}. Arrange its return with the owner.` : `${item} is overdue by about ${duration}${other ? ` from ${other}` : ''}. Confirm the return when you receive it.`;
        if (stage === 'restricted' && side === 'borrower') message += ' New borrowing requests, accepting wanted offers, and new wanted posts are unavailable until the owner confirms your return.';
      }
      alerts.push({ key: `${side}:${loan._id}:${due}:${stage}`, due, stage, side, heading, message, requestId: loan._id });
    }
  }
  return alerts.sort((a, b) => a.due - b.due);
}
