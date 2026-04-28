const url = "http://127.0.0.1:4321/api";
const intervalMs = 200;
const timeoutMs = 15000;

const start = Date.now();

async function waitForBackend() {
	while (Date.now() - start < timeoutMs) {
		try {
			const response = await fetch(url);
			if (response.ok) {
				return;
			}
		} catch {
			// Keep polling until the backend is ready.
		}

		await new Promise((resolve) => setTimeout(resolve, intervalMs));
	}

	throw new Error(`Backend was not ready at ${url} within ${timeoutMs}ms`);
}

waitForBackend().catch((error) => {
	console.error(error.message);
	process.exit(1);
});
