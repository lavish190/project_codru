const mongoose = require('mongoose');

const socialConnectionSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  provider: { 
    type: String, 
    enum: ['linkedin', 'linkedin_page', 'facebook', 'substack', 'meta', 'x'], // linkedin_page = posting as the company page
    required: true 
  },
  providerAccountId: { 
    type: String, 
    required: true 
  }, // e.g., LinkedIn Person URN or FB User ID
  profileName: String, 
  profilePicture: String, // LinkedIn or Facebook profile photo (their links expire, so it is refreshed about weekly)
  facebookUserId: String, // the person's own Facebook id (providerAccountId holds the Page id)
  profilePictureAt: Date,
  accessToken: { 
    type: String, 
    required: true 
  },
  refreshToken: String,
  tokenExpiresAt: Date, 
  tokenIssuedAt: Date,
  expiryWarningsSent: { type: [String], default: [] }, // "7d", "1d", "expired" reminders already sent
  
  // 🚨 NEW: Facebook Pages Support
  defaultPageId: {
    type: String
  },
  pages: [{
    pageId: String,
    name: String,
    accessToken: String
  }]
}, { timestamps: true });

socialConnectionSchema.index({ userId: 1, provider: 1 }, { unique: true });

module.exports = mongoose.model('SocialConnection', socialConnectionSchema);