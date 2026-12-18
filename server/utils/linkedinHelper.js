const { socialImageUrl } = require('./publishers/media');

// Downloads an image: the resized copy first, the original link if that fails.
const downloadImage = async (imageUrl) => {
  const resized = socialImageUrl(imageUrl);
  for (const url of resized === imageUrl ? [imageUrl] : [resized, imageUrl]) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      return { buffer: Buffer.from(await res.arrayBuffer()) };
    } catch { /* try the next link */ }
  }
  throw new Error("Could not download an image for LinkedIn.");
};

const uploadImageToLinkedIn = async (imageUrl, accessToken, personUrn) => {
  try {
    const registerRes = await fetch("https://api.linkedin.com/v2/assets?action=registerUpload", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Restli-Protocol-Version": "2.0.0"
      },
      body: JSON.stringify({
        registerUploadRequest: {
          recipes: ["urn:li:digitalmediaRecipe:feedshare-image"],
          owner: personUrn,
          serviceRelationships: [{ relationshipType: "OWNER", identifier: "urn:li:userGeneratedContent" }]
        }
      })
    });

    if (!registerRes.ok) {
      const errData = await registerRes.json().catch(() => ({}));
      const err = new Error(`LinkedIn image upload failed: ${errData.message || registerRes.status}`);
      err.status = registerRes.status;
      throw err;
    }
    const registerData = await registerRes.json();
    const uploadUrl = registerData.value.uploadMechanism["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"].uploadUrl;
    const assetUrn = registerData.value.asset;

    const image = await downloadImage(imageUrl);

    const uploadRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/octet-stream"
      },
      body: image.buffer
    });

    if (!uploadRes.ok) throw new Error(`LinkedIn image upload failed (${uploadRes.status})`);

    return assetUrn;
  } catch (error) {
    console.error("LinkedIn Image Upload Error:", error.message);
    throw error;
  }
};

module.exports = {
  uploadImageToLinkedIn
};
