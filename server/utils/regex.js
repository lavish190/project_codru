// Treat user text as plain text inside a MongoDB $regex (U11): escapes every special
// character, so "(", "*" or "[" can't break the query or make it slow (ReDoS).
const escapeRegex = (text) => String(text ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Short, escaped search text, or "" when there's nothing to search for
const searchText = (q, max = 50) => escapeRegex(String(q ?? "").trim().slice(0, max));

module.exports = { escapeRegex, searchText };
