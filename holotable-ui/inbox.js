// holotable-ui/inbox.js — the inbox notification, as plain functions.
// The counter stands out while something new has arrived; opening the
// dropdown is "looking", which marks everything up to the newest entry seen
// on every screen (operator, 2026-12-10). Looking never changes the inbox.
(function (root) {
  function inboxShown(feed, showAll) {
    const items = feed && Array.isArray(feed.items) ? feed.items : [];
    return showAll ? items : items.filter(i => i.new);
  }

  function inboxBadge(feed) {
    if (!feed || !Array.isArray(feed.items)) return { total: null, fresh: 0 };
    return { total: feed.items.length, fresh: feed.new || 0 };
  }

  function seenThrough(feed) {
    return feed && feed.new > 0 && feed.newest ? feed.newest : null;
  }

  const api = { inboxShown, inboxBadge, seenThrough };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Holo = Object.assign(root.Holo || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
