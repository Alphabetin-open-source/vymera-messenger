const { createTicket, listTickets, getTicket } = require('../services/supportService');

exports.create = async (req, res) => {
  try {
    const { subject, body, contactEmail, attachmentUrl } = req.body || {};
    if (!subject || !String(subject).trim() || !body || !String(body).trim()) {
      return res.status(400).json({ success: false, message: 'Subject and message are required' });
    }
    const email = String(contactEmail || req.user.email || '').trim();
    const ticket = await createTicket({
      userId: req.user.id,
      source: 'app',
      contactName: req.user.fullName || req.user.username || 'Vymera user',
      contactEmail: email,
      subject: String(subject).trim().slice(0, 160),
      body: String(body).trim().slice(0, 8000),
      attachmentUrl: attachmentUrl || null,
    });
    const full = await getTicket(ticket.id, req.user.id);
    res.json({ success: true, ...full });
  } catch (error) {
    console.error('Create support ticket error:', error);
    res.status(500).json({ success: false, message: 'Could not create the support ticket' });
  }
};

exports.mine = async (req, res) => {
  try {
    const tickets = await listTickets({ userId: req.user.id });
    res.json({ success: true, tickets });
  } catch (error) {
    console.error('List support tickets error:', error);
    res.status(500).json({ success: false, message: 'Could not load tickets' });
  }
};

exports.one = async (req, res) => {
  try {
    const data = await getTicket(req.params.id, req.user.id);
    if (!data) return res.status(404).json({ success: false, message: 'Ticket not found' });
    res.json({ success: true, ...data });
  } catch (error) {
    console.error('Get support ticket error:', error);
    res.status(500).json({ success: false, message: 'Could not load ticket' });
  }
};
