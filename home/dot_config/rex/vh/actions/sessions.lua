-- Go to the Nth session in sidebar order. Rex's own session.select takes an ID, not a position.
-- Bound to ctrl+; 1..9.

rex.action({
	name = "goto_session",
	title = "Go to Session by Position",
	category = "Sessions",
	keywords = "session workspace index number",
	args = { index = "integer" },
	run = function(_, args)
		local result, err = rex.call("session.list")
		if not result then
			rex.log("warn", "goto_session: " .. tostring(err))
			return
		end
		local session = (result.sessions or {})[args.index]
		if session then
			rex.client.queue("session.select", { session_id = session.session_id })
		end
	end,
})
