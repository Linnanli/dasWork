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
      - <button aria-expanded="false" class="rounded-md border px-3 py-2 text-sm disabled:opacity-50 shrink-0 bg-background [-webkit-app-region:no-drag]">账户</button> from <div data-slot="workspace-header-actions" class="absolute top-2 right-2 z-50 flex items-center">…</div> subtree intercepts pointer events
    - retrying click action
    - waiting 20ms
    2 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <button aria-expanded="false" class="rounded-md border px-3 py-2 text-sm disabled:opacity-50 shrink-0 bg-background [-webkit-app-region:no-drag]">账户</button> from <div data-slot="workspace-header-actions" class="absolute top-2 right-2 z-50 flex items-center">…</div> subtree intercepts pointer events
    - retrying click action
      - waiting 100ms
    56 × waiting for element to be visible, enabled and stable
       - element is visible, enabled and stable
       - scrolling into view if needed
       - done scrolling
       - <button aria-expanded="false" class="rounded-md border px-3 py-2 text-sm disabled:opacity-50 shrink-0 bg-background [-webkit-app-region:no-drag]">账户</button> from <div data-slot="workspace-header-actions" class="absolute top-2 right-2 z-50 flex items-center">…</div> subtree intercepts pointer events
     - retrying click action
       - waiting 500ms

```

# Test source

```ts
  686 | 
  687 |     toggle.click()
  688 |     const samples: WorkspaceTransitionSample[] = []
  689 |     const startedAt = performance.now()
  690 | 
  691 |     await new Promise<void>((resolve) => {
  692 |       const sampleFrame = (): void => {
  693 |         const workspace = document.querySelector<HTMLElement>('[data-slot="right-workspace-shell"]')
  694 |         const currentToggle = document.querySelector<HTMLElement>('[data-slot="workspace-toggle"]')
  695 |         const actionSlot = document.querySelector<HTMLElement>(
  696 |           '[data-slot="workspace-header-actions"] > div'
  697 |         )
  698 |         const toggleBounds = currentToggle?.getBoundingClientRect()
  699 |         samples.push({
  700 |           width: workspace?.getBoundingClientRect().width ?? 0,
  701 |           actionSlotWidth: actionSlot?.getBoundingClientRect().width ?? 0,
  702 |           toggleLeft: toggleBounds?.left ?? 0,
  703 |           toggleTop: toggleBounds?.top ?? 0
  704 |         })
  705 |         if (performance.now() - startedAt >= 320) {
  706 |           resolve()
  707 |           return
  708 |         }
  709 |         window.setTimeout(sampleFrame, 16)
  710 |       }
  711 |       sampleFrame()
  712 |     })
  713 | 
  714 |     return samples
  715 |   }, toggleLabel)
  716 | }
  717 | 
  718 | function expectMonotonicTransitionWidths(
  719 |   samples: WorkspaceTransitionSample[],
  720 |   direction: 'opening' | 'closing'
  721 | ): void {
  722 |   expect(samples.length).toBeGreaterThan(5)
  723 |   expectMonotonicValues(
  724 |     samples.map((sample) => sample.width),
  725 |     direction
  726 |   )
  727 |   expectMonotonicValues(
  728 |     samples.map((sample) => sample.actionSlotWidth),
  729 |     direction
  730 |   )
  731 | }
  732 | 
  733 | function expectMonotonicValues(values: number[], direction: 'opening' | 'closing'): void {
  734 |   const subpixelAnimationTolerance = 1
  735 |   for (let index = 1; index < values.length; index += 1) {
  736 |     const previous = values[index - 1]
  737 |     const current = values[index]
  738 |     if (direction === 'opening') {
  739 |       expect(current).toBeGreaterThanOrEqual(previous - subpixelAnimationTolerance)
  740 |     } else {
  741 |       expect(current).toBeLessThanOrEqual(previous + subpixelAnimationTolerance)
  742 |     }
  743 |   }
  744 | }
  745 | 
  746 | function expectStableTogglePosition(samples: WorkspaceTransitionSample[]): void {
  747 |   const first = samples[0]
  748 |   for (const sample of samples.slice(1)) {
  749 |     expect(Math.abs(sample.toggleLeft - first.toggleLeft)).toBeLessThanOrEqual(0.5)
  750 |     expect(Math.abs(sample.toggleTop - first.toggleTop)).toBeLessThanOrEqual(0.5)
  751 |   }
  752 | }
  753 | 
  754 | async function initializeProject(projectRoot: string): Promise<void> {
  755 |   await mkdir(join(projectRoot, 'src'), { recursive: true })
  756 |   await writeFile(join(projectRoot, 'README.md'), '# Right workspace\n', 'utf8')
  757 |   await writeFile(join(projectRoot, 'src', 'fixture.ts'), 'export const workspace = true\n', 'utf8')
  758 |   await writeFile(join(projectRoot, 'src', 'second.ts'), 'export const second = true\n', 'utf8')
  759 |   await execFile('git', ['init'], { cwd: projectRoot })
  760 |   await execFile('git', ['config', 'user.email', 'e2e@example.test'], { cwd: projectRoot })
  761 |   await execFile('git', ['config', 'user.name', 'E2E'], { cwd: projectRoot })
  762 |   await execFile('git', ['add', '.'], { cwd: projectRoot })
  763 |   await execFile('git', ['commit', '-m', 'initial'], { cwd: projectRoot })
  764 |   await writeFile(
  765 |     join(projectRoot, 'src', 'fixture.ts'),
  766 |     'export const workspace = false\n',
  767 |     'utf8'
  768 |   )
  769 | }
  770 | 
  771 | async function writePresentationFixture(path: string): Promise<void> {
  772 |   await copyFile(join(__dirname, 'fixtures', 'artifact-presentation.pptx'), path)
  773 | }
  774 | 
  775 | async function openRightWorkspace(page: Page): Promise<void> {
  776 |   const closeToggle = page.getByRole('button', { name: '关闭工作区', exact: true })
  777 |   const openToggle = page.getByRole('button', { name: '打开工作区', exact: true })
  778 |   await expect(openToggle).toBeVisible()
  779 |   await openToggle.click()
  780 |   await expect(closeToggle).toBeVisible()
  781 | }
  782 | 
  783 | async function openWorkspaceMenuItem(page: Page, label: string): Promise<void> {
  784 |   const menuTrigger = page.getByRole('button', { name: 'Open workspace tab', exact: true })
  785 |   if (await menuTrigger.isVisible().catch(() => false)) {
> 786 |     await menuTrigger.click()
      |                       ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  787 |     await page.getByRole('menuitem', { name: new RegExp(`^${label}`) }).click()
  788 |     return
  789 |   }
  790 | 
  791 |   const launcherLabels: Record<string, string> = {
  792 |     Review: '审阅',
  793 |     Terminal: '终端',
  794 |     Browser: '浏览器',
  795 |     Files: 'Open Files'
  796 |   }
  797 |   const launcherLabel = launcherLabels[label] ?? label
  798 |   await page
  799 |     .getByRole('button', {
  800 |       name: label === 'Files' ? launcherLabel : new RegExp(`^${launcherLabel}`)
  801 |     })
  802 |     .click()
  803 | }
  804 | 
  805 | async function expectWorkspaceTab(
  806 |   panel: Locator,
  807 |   name: string,
  808 |   options: { preview: boolean }
  809 | ): Promise<void> {
  810 |   const tab = panel.getByRole('tab', { name, exact: true })
  811 |   await expect(tab).toBeVisible()
  812 |   await expect(tab).toHaveAttribute('data-workspace-tab', 'true')
  813 |   await expect(tab.locator('xpath=..')).toHaveAttribute('data-preview', String(options.preview))
  814 | }
  815 | 
  816 | async function startVisibleTerminalIfAvailable(page: Page): Promise<boolean> {
  817 |   const xterm = page.locator('.xterm')
  818 |   const unavailable = page.getByText(/终端原生模块不可用|无法启动终端|node-pty/u)
  819 |   return Promise.race([
  820 |     xterm.waitFor({ state: 'visible', timeout: 7_500 }).then(() => true),
  821 |     unavailable.waitFor({ state: 'visible', timeout: 7_500 }).then(() => false)
  822 |   ])
  823 | }
  824 | 
  825 | async function activeTerminalSessionId(panel: Locator): Promise<string> {
  826 |   const tabId = await panel
  827 |     .locator('[role="tab"][aria-selected="true"][data-workspace-tab-id^="terminal:"]')
  828 |     .getAttribute('data-workspace-tab-id')
  829 |   if (!tabId?.startsWith('terminal:')) throw new Error('Missing active terminal tab id')
  830 |   return tabId.slice('terminal:'.length)
  831 | }
  832 | 
  833 | async function waitForActiveTerminalSessionChange(
  834 |   panel: Locator,
  835 |   previousSessionId: string
  836 | ): Promise<string> {
  837 |   await expect
  838 |     .poll(async () => activeTerminalSessionId(panel), { timeout: 10_000 })
  839 |     .not.toBe(previousSessionId)
  840 |   return activeTerminalSessionId(panel)
  841 | }
  842 | 
  843 | async function typeVisibleTerminalCommand(page: Page, command: string): Promise<void> {
  844 |   const terminalInput = page.locator('.xterm-helper-textarea').last()
  845 |   await terminalInput.focus()
  846 |   await page.keyboard.type(command)
  847 |   await page.keyboard.press('Enter')
  848 | }
  849 | 
  850 | async function expectTerminalSnapshot(
  851 |   page: Page,
  852 |   sessionId: string,
  853 |   expectedFragments: string[],
  854 |   forbiddenFragments: string[] = []
  855 | ): Promise<void> {
  856 |   await expect
  857 |     .poll(
  858 |       async () =>
  859 |         page.evaluate(async (id) => {
  860 |           const snapshot = await window.desktopApp.workspace.terminal.snapshot({
  861 |             version: 2,
  862 |             sessionId: id
  863 |           })
  864 |           return snapshot.output
  865 |         }, sessionId),
  866 |       { timeout: 10_000 }
  867 |     )
  868 |     .toEqual(expect.stringContaining(expectedFragments.at(-1) ?? ''))
  869 | 
  870 |   const output = await page.evaluate(async (id) => {
  871 |     const snapshot = await window.desktopApp.workspace.terminal.snapshot({
  872 |       version: 2,
  873 |       sessionId: id
  874 |     })
  875 |     return snapshot.output
  876 |   }, sessionId)
  877 |   for (const fragment of expectedFragments) expect(output).toContain(fragment)
  878 |   for (const fragment of forbiddenFragments) expect(output).not.toContain(fragment)
  879 | }
  880 | 
  881 | async function dragActiveTabToPanel(
  882 |   page: Page,
  883 |   sourcePanel: Locator,
  884 |   destinationPanel: Locator
  885 | ): Promise<void> {
  886 |   const sourceTab = sourcePanel.locator('[role="tab"][aria-selected="true"]').first()
```