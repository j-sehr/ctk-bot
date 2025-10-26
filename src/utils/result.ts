export type AsyncResult<V, E> = Promise<Result<V, E>>;
export class Result<V, E> {
	static wrapAsync<T, E>(promise: Promise<T>): Promise<Result<T, E>> {
		return promise.then((value) => Result.ok<T>(value)).catch((error) => Result.error<E>(error as E));
	}

	static wrap<T, E>(func: () => T): Result<T, E> {
		try {
			return Result.ok(func());
		} catch (error) {
			return Result.error(error as E);
		}
	}

	static ok<T>(value?: T): Result<T, never> {
		return new Result<T, never>(value ?? null);
	}

	static error<E>(error: E): Result<never, E> {
		return new Result<never, E>(undefined, error);
	}

	constructor(
		public value: V | undefined | null,
		public error: E | undefined = undefined,
	) {}

	isOk(): boolean {
		return this.value !== undefined;
	}

	isError(): boolean {
		return this.value === undefined;
	}

	unwrap(): V {
		if (this.isError()) {
			throw this.error;
		}
		return this.value as V;
	}

	unwrapError(): Error {
		if (this.isOk()) {
			throw new Error("Result is success");
		}
		return this.error as Error;
	}

	async mapAsync<U>(func: (value: V) => Promise<U>): AsyncResult<U, E> {
		if (this.isOk()) {
			return Result.ok(await func(this.value as V));
		}
		return Result.error(this.error as E);
	}

	map<U>(func: (value: V) => U): Result<U, E> {
		if (this.isOk()) {
			return Result.ok(func(this.value as V));
		}
		return Result.error(this.error as E);
	}

	mapError<U>(func: (error: Error) => U): Result<V, U> {
		if (this.isError()) {
			return Result.error(func(this.error as Error));
		}
		return Result.ok(this.value as V);
	}

	changeTypes<U = null, F = Error>(
		success: (value: V) => U = (_) => null as U,
		failure: (error: E) => F = (e) => (e instanceof Error ? e : new Error(e as string)) as F,
	): Result<U, F> {
		if (this.isOk()) {
			return Result.ok(success(this.value as V));
		}
		return Result.error(failure(this.error as E));
	}
}
