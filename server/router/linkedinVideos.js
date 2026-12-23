// Team view of the LinkedIn page video schedule (read from schedule.csv in Drive).
const express = require('express');
const authenticate = require('../middleware/authenticate');
const { requireStaff } = require('../middleware/requireRole');
const LinkedInVideoPost = require('../models/linkedinVideoPostSchema');
const { syncLinkedInVideoSchedule } = require('../utils/linkedinPageVideos');

const router = express.Router();

const FIELDS = 'fileName caption title scheduledAt status error postUrn postedAt';

// Upcoming posts plus the last two weeks
router.get('/linkedin-videos', authenticate, requireStaff, async (req, res) => {
  try {
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const items = await LinkedInVideoPost.find({ status: { $ne: 'removed' }, scheduledAt: { $gte: since } })
      .select(FIELDS).sort({ scheduledAt: 1 }).limit(200).lean();
    res.json({ folderSet: !!(process.env.LINKEDIN_VIDEO_FOLDER_ID || '').trim(), items });
  } catch (err) {
    console.error('LinkedIn videos list error:', err);
    res.status(500).json({ error: 'Could not load the LinkedIn video schedule' });
  }
});

// Read schedule.csv now instead of waiting for the 15-minute check
router.post('/linkedin-videos/sync', authenticate, requireStaff, async (req, res) => {
  try {
    res.json(await syncLinkedInVideoSchedule());
  } catch (err) {
    console.error('LinkedIn videos sync error:', err);
    res.status(500).json({ error: `Could not read schedule.csv: ${err.message}` });
  }
});

module.exports = router;
