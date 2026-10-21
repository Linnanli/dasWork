/* eslint-disable @typescript-eslint/explicit-function-return-type -- Read-only journal observation in the disposable workbench verifier. */
export async function readWorkbenchOwnerSnapshot(read) {
  for (let retries = 0; ; retries++) {
    try {
      return { owners: await read(), retries }
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'Owner index changed while opening' ||
        retries >= 2
      )
        throw error
    }
  }
}
