const assert = require('node:assert/strict');

module.exports = async function approvePayment(applicant_id) {
  const post = async (path, body, token) => {
    const response = await fetch('http://localhost:3000/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body)
    });
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const admin = await post('login', { username: 'masteradmin', password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!' });
  const payment = await post('admin/verify-payment', { applicant_id, action: 'approve' }, admin.session.access_token);
  assert.equal(payment.status, 'paid');
  assert.match(payment.receipt_no, /^TNV-R-\d{4}-\d{4,}$/);
  return payment;
};
