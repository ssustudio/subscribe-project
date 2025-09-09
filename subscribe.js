// ----------------------
// CONNECTOR: subscribe.js
// ----------------------

export default async function handler(req, res) {
  // Allow form submissions from your website
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Only POST requests allowed' });
  }

  try {
    // Read the name and email from the form
    const { email, first_name } = req.body;

    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    // ----------------------
    // ⚡ IMPORTANT — DO NOT CHANGE
    // ----------------------
    const API_KEY = process.env.FLODESK_API_KEY;      // set this in Vercel
    const SEGMENT_ID = process.env.FLODESK_SEGMENT_ID; // set this in Vercel

    const payload = {
      email,
      first_name: first_name || '',
      segment_ids: [SEGMENT_ID],
      double_optin: false
    };

    const auth = Buffer.from(`${API_KEY}:`).toString('base64');

    // Send the data to Flodesk
    const response = await fetch('https://api.flodesk.com/v1/subscribers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${auth}`
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(502).json({ error: 'Flodesk error', details: data });
    }

    return res.status(200).json({ success: true, subscriber: data });

  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
}