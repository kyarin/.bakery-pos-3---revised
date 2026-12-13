// Send only resource revisions. Clients fetch their own data after a change.
const clients = new Set();
const revisions = Object.create(null);

function snapshot() {
	return "data: " + JSON.stringify(revisions) + "\n\n";
}

function subscribe(req, res) {
	if (!req.session?.user) return res.sendStatus(401);
	res.set({
		"Content-Type": "text/event-stream",
		"Cache-Control": "no-cache, no-transform",
		"X-Accel-Buffering": "no",
	});
	res.write(snapshot());
	clients.add(res);
	const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 25000);
	const expiry = setTimeout(() => res.end(), req.session.cookie.maxAge);
	res.once("close", () => {
		clients.delete(res);
		clearInterval(heartbeat);
		clearTimeout(expiry);
	});
}

function watch(resource) {
	revisions[resource] = 0;
	return (req, res, next) => {
		if (["POST", "PUT", "DELETE", "PATCH"].includes(req.method)) {
			res.once("finish", () => {
				if (res.statusCode < 200 || res.statusCode >= 300) return;
				revisions[resource]++;
				const message = snapshot();
				for (const client of clients) client.write(message);
			});
		}
		next();
	};
}

module.exports = { subscribe, watch };

