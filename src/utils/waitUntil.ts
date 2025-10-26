import { type AsyncResult, Result } from "./result";

export async function waitUntil(
	predicate: () => boolean,
	timeout: number = 5000,
	interval: number = 100,
): AsyncResult<null, Error> {
	return Result.wrapAsync(
		new Promise((resolve, reject) => {
			if (timeout > 0) {
				const timeoutId = setTimeout(() => {
					if (timeoutId) {
						clearTimeout(timeoutId);
					}
					if (check) {
						check.unref();
						clearInterval(check);
					}
					reject(new Error("Timeout"));
				}, timeout);
			}

			const check = setInterval(() => {
				if (!predicate()) {
					return;
				}

				console.log("Shutting down check interval...");

				check.close();
				clearInterval(check);
				resolve(null);
			}, interval);
			check.ref();
		}),
	);
}
