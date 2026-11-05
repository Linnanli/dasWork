import { test as base, expect } from './enterprise.js';
import { NativeBudgetDebugger } from './native-budget-jdwp.js';
import { NativeBudgetLeaseDeployment } from './native-budget-lease.js';

export class NativeBudgetLateAckDeployment extends NativeBudgetLeaseDeployment {
  override compose(args: string[], input?: string, timeout?: number) {
    return super.compose(['-f', 'testing/compose.native-budget-late-ack.yml', ...args], input, timeout);
  }
  async debugger() {
    if (process.env.MANAGEMENT_NATIVE_BUDGET_LATE_ACK !== 'true')
      throw new Error('Explicit owned budget debugger required');
    await this.javaContainer('backend');
    const address = await this.compose(['port', 'backend', '5005']);
    expect(address).toMatch(/^127\.0\.0\.1:\d+$/);
    const driver = new NativeBudgetDebugger();
    await driver.connect(Number(address.split(':')[1]));
    return driver;
  }
}
export const test = base.extend<{}, { deployment: NativeBudgetLateAckDeployment }>({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const deployment = new NativeBudgetLateAckDeployment();
      try {
        await deployment.start();
        await use(deployment);
      } finally {
        await deployment.stop();
      }
    },
    { scope: 'worker', timeout: 480_000 }
  ]
});
export { expect };
