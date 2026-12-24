// Launch day: removes test orders, their payments, and every wallet from the app database. Runs as the app user.
// CFG.mode = "list" (default, changes nothing) | "apply". CFG.keepOrders = "10007,10009" keeps those orders.
// All changes are one transaction: everything or nothing. Prints no names, phone numbers or card data.
const conn = connectAs(CFG.appUser, CFG.appPass, "admin");
const keep = (CFG.keepOrders || "").split(",").filter(Boolean).map(Number);

function plan(d) {
  const orders = d.orders.find({}, { orderNumber: 1, status: 1, totalAmount: 1, createdAt: 1, items: 1 }).sort({ orderNumber: 1 }).toArray();
  const kept = orders.filter((o) => keep.includes(Number(o.orderNumber)));
  const missing = keep.filter((n) => !kept.some((o) => Number(o.orderNumber) === n));
  if (missing.length) throw new Error("keep: no such order: " + missing.join(", "));
  const keptIds = kept.map((o) => o._id);
  const notKept = { order: { $nin: keptIds } };
  return {
    orders, kept, keptIds,
    // Order matters only for reading the report; the transaction makes it atomic.
    deletes: [
      ["orders", { _id: { $nin: keptIds } }],
      ["payments", notKept],
      ["paymentlinks", notKept],
      ["couponredemptions", notKept],
      // The app rebuilds these counters from couponredemptions on the next use of a coupon.
      ["couponuserusages", {}],
      ["notifications", { audience: "user", "ref.kind": "order", "ref.id": { $nin: keptIds } }],
      ["wallets", {}],
      ["wallettransactions", {}],
      ["wallettopups", {}],
      ["withdrawalrequests", {}],
    ],
  };
}

const db0 = conn.getDB(CFG.appDb);
const p = plan(db0);
print("orders in the database:");
p.orders.forEach((o) => {
  const pays = db0.payments.find({ order: o._id, status: { $in: ["paid", "refunded"] } }).toArray();
  const how = pays.map((x) => `${x.method || x.provider}:${Number(x.amount) + Number(x.walletAmount || 0)}:${x.status}${x.refId ? " ref " + x.refId : ""}`).join(" + ");
  print(`  #${o.orderNumber}  ${o.createdAt.toISOString().slice(0, 16)}  ${o.status}  ${o.totalAmount}  [${how || "not paid"}]  ${p.kept.includes(o) ? "KEEP" : "delete"}`);
});
print("to delete:");
p.deletes.forEach(([c, f]) => print(`  ${c}: ${db0[c].countDocuments(f)}`));
const balance = db0.wallets.aggregate([{ $group: { _id: null, t: { $sum: "$balance" } } }]).toArray()[0];
print(`wallet money that disappears: ${balance ? balance.t : 0} toman`);

const sold = {};
p.orders.filter((o) => !p.kept.includes(o) && !["cancelled", "returned"].includes(o.status))
  .forEach((o) => o.items.forEach((i) => { const k = `${i.title} / ${i.unit}${i.colorName ? " / " + i.colorName : ""}`; sold[k] = (sold[k] || 0) + Number(i.quantity); }));
print("stock taken by these orders (NOT given back; correct it in the panel):");
Object.keys(sold).forEach((k) => print(`  ${k}: ${sold[k]}`));
if (!Object.keys(sold).length) print("  (none)");
print(`not touched, check in the panel: reviews=${db0.reviews.countDocuments({ deletedAt: null })} checks=${db0.checks.countDocuments({})} coupons=${db0.coupons.countDocuments({})} referrals=${db0.referrals.countDocuments({})}`);

if (CFG.mode !== "apply") {
  print("LIST ONLY: nothing was changed");
} else {
  if (String(p.orders.length - p.kept.length) !== CFG.token) throw new Error("the number of orders changed since the list was shown; nothing was changed");
  const session = conn.startSession();
  try {
    session.withTransaction(() => {
      const d = session.getDatabase(CFG.appDb);
      p.deletes.forEach(([c, f]) => d[c].deleteMany(f));
      d.coupons.find({}, { _id: 1 }).toArray().forEach((c) =>
        d.coupons.updateOne({ _id: c._id }, { $set: { usedCount: d.couponredemptions.countDocuments({ coupon: c._id }) } }));
    });
  } finally { session.endSession(); }
  const left = p.deletes.map(([c, f]) => [c, db0[c].countDocuments(f)]).filter((x) => x[1] > 0);
  if (left.length) throw new Error("left over: " + JSON.stringify(left));
  print(`DONE: orders left ${db0.orders.countDocuments({})}, wallets left ${db0.wallets.countDocuments({})}`);
}
