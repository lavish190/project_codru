const { publishToLinkedIn, deleteFromLinkedIn } = require('./linkedinPublisher');
const { publishToFacebook } = require('./facebookPublisher');
// const { publishToInstagram } = require('./instagramPublisher');

module.exports = {
  publishToLinkedIn,
  deleteFromLinkedIn,
  publishToFacebook,
  // publishToInstagram
};