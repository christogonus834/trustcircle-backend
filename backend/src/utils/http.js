function asyncRoute(fn) { return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next); }
function fail(res, status, message) { return res.status(status).json({ error: message }); }
module.exports = { asyncRoute, fail };
