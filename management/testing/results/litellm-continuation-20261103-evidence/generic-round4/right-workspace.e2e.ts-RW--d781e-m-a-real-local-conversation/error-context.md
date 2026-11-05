# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: right-workspace.e2e.ts >> RW-E2E-01 opens the four workspace surfaces from a real local conversation
- Location: tests/e2e/right-workspace.e2e.ts:22:5

# Error details

```
TimeoutError: locator.click: Timeout 30000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Open workspace tab', exact: true })
    - locator resolved to <button type="button" data-size="icon-xs" data-state="closed" data-variant="ghost" aria-haspopup="menu" aria-expanded="false" data-slot="popover-trigger" aria-label="Open workspace tab" class="inline-flex items-center justify-center gap-2 text-sm font-normal whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria…>…</button>
  - attempting click action
    2 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <button aria-expanded="false" class="rounded-md border px-3 py-2 text-sm disabled:opacity-50 fixed right-40 top-3 z-50 bg-background [-webkit-app-region:no-drag]">账户</button> intercepts pointer events
    - retrying click action
    - waiting 20ms
    2 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <button aria-expanded="false" class="rounded-md border px-3 py-2 text-sm disabled:opacity-50 fixed right-40 top-3 z-50 bg-background [-webkit-app-region:no-drag]">账户</button> intercepts pointer events
    - retrying click action
      - waiting 100ms
    56 × waiting for element to be visible, enabled and stable
       - element is visible, enabled and stable
       - scrolling into view if needed
       - done scrolling
       - <button aria-expanded="false" class="rounded-md border px-3 py-2 text-sm disabled:opacity-50 fixed right-40 top-3 z-50 bg-background [-webkit-app-region:no-drag]">账户</button> intercepts pointer events
     - retrying click action
       - waiting 500ms

```

# Test source

```ts
  674 | 
  675 |     toggle.click()
  676 |     const samples: WorkspaceTransitionSample[] = []
  677 |     const startedAt = performance.now()
  678 | 
  679 |     await new Promise<void>((resolve) => {
  680 |       const sampleFrame = (): void => {
  681 |         const workspace = document.querySelector<HTMLElement>('[data-slot="right-workspace-shell"]')
  682 |         const currentToggle = document.querySelector<HTMLElement>('[data-slot="workspace-toggle"]')
  683 |         const actionSlot = document.querySelector<HTMLElement>(
  684 |           '[data-slot="workspace-header-actions"] > div'
  685 |         )
  686 |         const toggleBounds = currentToggle?.getBoundingClientRect()
  687 |         samples.push({
  688 |           width: workspace?.getBoundingClientRect().width ?? 0,
  689 |           actionSlotWidth: actionSlot?.getBoundingClientRect().width ?? 0,
  690 |           toggleLeft: toggleBounds?.left ?? 0,
  691 |           toggleTop: toggleBounds?.top ?? 0
  692 |         })
  693 |         if (performance.now() - startedAt >= 320) {
  694 |           resolve()
  695 |           return
  696 |         }
  697 |         window.setTimeout(sampleFrame, 16)
  698 |       }
  699 |       sampleFrame()
  700 |     })
  701 | 
  702 |     return samples
  703 |   }, toggleLabel)
  704 | }
  705 | 
  706 | function expectMonotonicTransitionWidths(
  707 |   samples: WorkspaceTransitionSample[],
  708 |   direction: 'opening' | 'closing'
  709 | ): void {
  710 |   expect(samples.length).toBeGreaterThan(5)
  711 |   expectMonotonicValues(
  712 |     samples.map((sample) => sample.width),
  713 |     direction
  714 |   )
  715 |   expectMonotonicValues(
  716 |     samples.map((sample) => sample.actionSlotWidth),
  717 |     direction
  718 |   )
  719 | }
  720 | 
  721 | function expectMonotonicValues(values: number[], direction: 'opening' | 'closing'): void {
  722 |   const subpixelAnimationTolerance = 1
  723 |   for (let index = 1; index < values.length; index += 1) {
  724 |     const previous = values[index - 1]
  725 |     const current = values[index]
  726 |     if (direction === 'opening') {
  727 |       expect(current).toBeGreaterThanOrEqual(previous - subpixelAnimationTolerance)
  728 |     } else {
  729 |       expect(current).toBeLessThanOrEqual(previous + subpixelAnimationTolerance)
  730 |     }
  731 |   }
  732 | }
  733 | 
  734 | function expectStableTogglePosition(samples: WorkspaceTransitionSample[]): void {
  735 |   const first = samples[0]
  736 |   for (const sample of samples.slice(1)) {
  737 |     expect(Math.abs(sample.toggleLeft - first.toggleLeft)).toBeLessThanOrEqual(0.5)
  738 |     expect(Math.abs(sample.toggleTop - first.toggleTop)).toBeLessThanOrEqual(0.5)
  739 |   }
  740 | }
  741 | 
  742 | async function initializeProject(projectRoot: string): Promise<void> {
  743 |   await mkdir(join(projectRoot, 'src'), { recursive: true })
  744 |   await writeFile(join(projectRoot, 'README.md'), '# Right workspace\n', 'utf8')
  745 |   await writeFile(join(projectRoot, 'src', 'fixture.ts'), 'export const workspace = true\n', 'utf8')
  746 |   await writeFile(join(projectRoot, 'src', 'second.ts'), 'export const second = true\n', 'utf8')
  747 |   await execFile('git', ['init'], { cwd: projectRoot })
  748 |   await execFile('git', ['config', 'user.email', 'e2e@example.test'], { cwd: projectRoot })
  749 |   await execFile('git', ['config', 'user.name', 'E2E'], { cwd: projectRoot })
  750 |   await execFile('git', ['add', '.'], { cwd: projectRoot })
  751 |   await execFile('git', ['commit', '-m', 'initial'], { cwd: projectRoot })
  752 |   await writeFile(
  753 |     join(projectRoot, 'src', 'fixture.ts'),
  754 |     'export const workspace = false\n',
  755 |     'utf8'
  756 |   )
  757 | }
  758 | 
  759 | async function writePresentationFixture(path: string): Promise<void> {
  760 |   await copyFile(join(__dirname, 'fixtures', 'artifact-presentation.pptx'), path)
  761 | }
  762 | 
  763 | async function openRightWorkspace(page: Page): Promise<void> {
  764 |   const closeToggle = page.getByRole('button', { name: '关闭工作区', exact: true })
  765 |   const openToggle = page.getByRole('button', { name: '打开工作区', exact: true })
  766 |   await expect(openToggle).toBeVisible()
  767 |   await openToggle.click()
  768 |   await expect(closeToggle).toBeVisible()
  769 | }
  770 | 
  771 | async function openWorkspaceMenuItem(page: Page, label: string): Promise<void> {
  772 |   const menuTrigger = page.getByRole('button', { name: 'Open workspace tab', exact: true })
  773 |   if (await menuTrigger.isVisible().catch(() => false)) {
> 774 |     await menuTrigger.click()
      |                       ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  775 |     await page.getByRole('menuitem', { name: new RegExp(`^${label}`) }).click()
  776 |     return
  777 |   }
  778 | 
  779 |   const launcherLabels: Record<string, string> = {
  780 |     Review: '审阅',
  781 |     Terminal: '终端',
  782 |     Browser: '浏览器',
  783 |     Files: 'Open Files'
  784 |   }
  785 |   const launcherLabel = launcherLabels[label] ?? label
  786 |   await page
  787 |     .getByRole('button', {
  788 |       name: label === 'Files' ? launcherLabel : new RegExp(`^${launcherLabel}`)
  789 |     })
  790 |     .click()
  791 | }
  792 | 
  793 | async function expectWorkspaceTab(
  794 |   panel: Locator,
  795 |   name: string,
  796 |   options: { preview: boolean }
  797 | ): Promise<void> {
  798 |   const tab = panel.getByRole('tab', { name, exact: true })
  799 |   await expect(tab).toBeVisible()
  800 |   await expect(tab).toHaveAttribute('data-workspace-tab', 'true')
  801 |   await expect(tab.locator('xpath=..')).toHaveAttribute('data-preview', String(options.preview))
  802 | }
  803 | 
  804 | async function startVisibleTerminalIfAvailable(page: Page): Promise<boolean> {
  805 |   const xterm = page.locator('.xterm')
  806 |   const unavailable = page.getByText(/终端原生模块不可用|无法启动终端|node-pty/u)
  807 |   return Promise.race([
  808 |     xterm.waitFor({ state: 'visible', timeout: 7_500 }).then(() => true),
  809 |     unavailable.waitFor({ state: 'visible', timeout: 7_500 }).then(() => false)
  810 |   ])
  811 | }
  812 | 
  813 | async function activeTerminalSessionId(panel: Locator): Promise<string> {
  814 |   const tabId = await panel
  815 |     .locator('[role="tab"][aria-selected="true"][data-workspace-tab-id^="terminal:"]')
  816 |     .getAttribute('data-workspace-tab-id')
  817 |   if (!tabId?.startsWith('terminal:')) throw new Error('Missing active terminal tab id')
  818 |   return tabId.slice('terminal:'.length)
  819 | }
  820 | 
  821 | async function waitForActiveTerminalSessionChange(
  822 |   panel: Locator,
  823 |   previousSessionId: string
  824 | ): Promise<string> {
  825 |   await expect
  826 |     .poll(async () => activeTerminalSessionId(panel), { timeout: 10_000 })
  827 |     .not.toBe(previousSessionId)
  828 |   return activeTerminalSessionId(panel)
  829 | }
  830 | 
  831 | async function typeVisibleTerminalCommand(page: Page, command: string): Promise<void> {
  832 |   const terminalInput = page.locator('.xterm-helper-textarea').last()
  833 |   await terminalInput.focus()
  834 |   await page.keyboard.type(command)
  835 |   await page.keyboard.press('Enter')
  836 | }
  837 | 
  838 | async function expectTerminalSnapshot(
  839 |   page: Page,
  840 |   sessionId: string,
  841 |   expectedFragments: string[],
  842 |   forbiddenFragments: string[] = []
  843 | ): Promise<void> {
  844 |   await expect
  845 |     .poll(
  846 |       async () =>
  847 |         page.evaluate(async (id) => {
  848 |           const snapshot = await window.desktopApp.workspace.terminal.snapshot({
  849 |             version: 2,
  850 |             sessionId: id
  851 |           })
  852 |           return snapshot.output
  853 |         }, sessionId),
  854 |       { timeout: 10_000 }
  855 |     )
  856 |     .toEqual(expect.stringContaining(expectedFragments.at(-1) ?? ''))
  857 | 
  858 |   const output = await page.evaluate(async (id) => {
  859 |     const snapshot = await window.desktopApp.workspace.terminal.snapshot({
  860 |       version: 2,
  861 |       sessionId: id
  862 |     })
  863 |     return snapshot.output
  864 |   }, sessionId)
  865 |   for (const fragment of expectedFragments) expect(output).toContain(fragment)
  866 |   for (const fragment of forbiddenFragments) expect(output).not.toContain(fragment)
  867 | }
  868 | 
  869 | async function dragActiveTabToPanel(
  870 |   page: Page,
  871 |   sourcePanel: Locator,
  872 |   destinationPanel: Locator
  873 | ): Promise<void> {
  874 |   const sourceTab = sourcePanel.locator('[role="tab"][aria-selected="true"]').first()
```