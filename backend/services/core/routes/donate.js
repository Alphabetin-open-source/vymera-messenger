const express = require('express');
const crypto = require('crypto');
const router = express.Router();

const PAYU_KEY = process.env.PAYU_MERCHANT_KEY;
const PAYU_SALT = process.env.PAYU_MERCHANT_SALT;
const PAYU_ENV = (process.env.PAYU_ENV || 'test').toLowerCase();
const PAYU_BASE = PAYU_ENV === 'production' ? 'https://secure.payu.in' : 'https://test.payu.in';

const sha512 = (s) => crypto.createHash('sha512').update(s).digest('hex');

// POST /api/donate/create — create a PayU donation order.
// Body: { amount (INR), name?, email?, phone? }
// Returns PayU checkout params; the client auto-submits a form to PayU.
router.post('/create', (req, res) => {
  if (!PAYU_KEY || !PAYU_SALT) {
    return res.status(503).json({ success: false, message: 'Donations are not configured yet' });
  }

  const amount = Number(req.body.amount);
  const name = String(req.body.name || 'Vymera Supporter').slice(0, 100);
  const email = String(req.body.email || 'donor@vymera.app').slice(0, 100);
  const phone = String(req.body.phone || '').replace(/[^\d+]/g, '').slice(0, 15);

  if (!Number.isFinite(amount) || amount < 10 || amount > 1000000) {
    return res.status(400).json({ success: false, message: 'Amount must be between ₹10 and ₹10,00,000' });
  }

  const txnid = `VYM-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const productinfo = 'Vymera Donation';
  const udf1 = phone;
  const udf2 = '';
  const udf3 = '';
  const udf4 = '';
  const udf5 = '';

  // PayU hash: key|txnid|amount|productinfo|firstname|email|udf1-5|salt
  const hashString = [
    PAYU_KEY, txnid, amount.toFixed(2), productinfo, name, email,
    udf1, udf2, udf3, udf4, udf5, PAYU_SALT,
  ].join('|');
  const hash = sha512(hashString);

  const base = process.env.PUBLIC_WEB_BASE || 'https://vymera.app';
  res.json({
    success: true,
    action: `${PAYU_BASE}/_payment`,
    params: {
      key: PAYU_KEY,
      txnid,
      amount: amount.toFixed(2),
      productinfo,
      firstname: name,
      email,
      phone,
      udf1, udf2, udf3, udf4, udf5,
      hash,
      surl: `${base}/?donated=1`,
      furl: `${base}/?donate=cancelled`,
      service_provider: 'payu_paisa',
    },
  });
});

module.exports = router;
