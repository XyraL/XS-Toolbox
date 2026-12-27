// The second half of remote.test.mjs: the passcode, refusals, rest mode and closing the app. It has ports of its own, so both can run at once.
process.env.PART = '2'; await import('./remote.test.mjs');
