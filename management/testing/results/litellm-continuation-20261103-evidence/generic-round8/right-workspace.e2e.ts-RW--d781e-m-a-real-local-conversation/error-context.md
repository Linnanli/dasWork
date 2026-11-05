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
  - waiting for getByRole('menuitem', { name: /^Review/ })

```

# Test source

```ts
  692 |     toggle.click()
  693 |     const samples: WorkspaceTransitionSample[] = []
  694 |     const startedAt = performance.now()
  695 | 
  696 |     await new Promise<void>((resolve) => {
  697 |       const sampleFrame = (): void => {
  698 |         const workspace = document.querySelector<HTMLElement>('[data-slot="right-workspace-shell"]')
  699 |         const currentToggle = document.querySelector<HTMLElement>('[data-slot="workspace-toggle"]')
  700 |         const actionSlot = document.querySelector<HTMLElement>(
  701 |           '[data-slot="workspace-header-actions"] > div'
  702 |         )
  703 |         const toggleBounds = currentToggle?.getBoundingClientRect()
  704 |         samples.push({
  705 |           width: workspace?.getBoundingClientRect().width ?? 0,
  706 |           actionSlotWidth: actionSlot?.getBoundingClientRect().width ?? 0,
  707 |           toggleLeft: toggleBounds?.left ?? 0,
  708 |           toggleTop: toggleBounds?.top ?? 0
  709 |         })
  710 |         if (performance.now() - startedAt >= 320) {
  711 |           resolve()
  712 |           return
  713 |         }
  714 |         window.setTimeout(sampleFrame, 16)
  715 |       }
  716 |       sampleFrame()
  717 |     })
  718 | 
  719 |     return samples
  720 |   }, toggleLabel)
  721 | }
  722 | 
  723 | function expectMonotonicTransitionWidths(
  724 |   samples: WorkspaceTransitionSample[],
  725 |   direction: 'opening' | 'closing'
  726 | ): void {
  727 |   expect(samples.length).toBeGreaterThan(5)
  728 |   expectMonotonicValues(
  729 |     samples.map((sample) => sample.width),
  730 |     direction
  731 |   )
  732 |   expectMonotonicValues(
  733 |     samples.map((sample) => sample.actionSlotWidth),
  734 |     direction
  735 |   )
  736 | }
  737 | 
  738 | function expectMonotonicValues(values: number[], direction: 'opening' | 'closing'): void {
  739 |   const subpixelAnimationTolerance = 1
  740 |   for (let index = 1; index < values.length; index += 1) {
  741 |     const previous = values[index - 1]
  742 |     const current = values[index]
  743 |     if (direction === 'opening') {
  744 |       expect(current).toBeGreaterThanOrEqual(previous - subpixelAnimationTolerance)
  745 |     } else {
  746 |       expect(current).toBeLessThanOrEqual(previous + subpixelAnimationTolerance)
  747 |     }
  748 |   }
  749 | }
  750 | 
  751 | function expectStableTogglePosition(samples: WorkspaceTransitionSample[]): void {
  752 |   const first = samples[0]
  753 |   for (const sample of samples.slice(1)) {
  754 |     expect(Math.abs(sample.toggleLeft - first.toggleLeft)).toBeLessThanOrEqual(0.5)
  755 |     expect(Math.abs(sample.toggleTop - first.toggleTop)).toBeLessThanOrEqual(0.5)
  756 |   }
  757 | }
  758 | 
  759 | async function initializeProject(projectRoot: string): Promise<void> {
  760 |   await mkdir(join(projectRoot, 'src'), { recursive: true })
  761 |   await writeFile(join(projectRoot, 'README.md'), '# Right workspace\n', 'utf8')
  762 |   await writeFile(join(projectRoot, 'src', 'fixture.ts'), 'export const workspace = true\n', 'utf8')
  763 |   await writeFile(join(projectRoot, 'src', 'second.ts'), 'export const second = true\n', 'utf8')
  764 |   await execFile('git', ['init'], { cwd: projectRoot })
  765 |   await execFile('git', ['config', 'user.email', 'e2e@example.test'], { cwd: projectRoot })
  766 |   await execFile('git', ['config', 'user.name', 'E2E'], { cwd: projectRoot })
  767 |   await execFile('git', ['add', '.'], { cwd: projectRoot })
  768 |   await execFile('git', ['commit', '-m', 'initial'], { cwd: projectRoot })
  769 |   await writeFile(
  770 |     join(projectRoot, 'src', 'fixture.ts'),
  771 |     'export const workspace = false\n',
  772 |     'utf8'
  773 |   )
  774 | }
  775 | 
  776 | async function writePresentationFixture(path: string): Promise<void> {
  777 |   await copyFile(join(__dirname, 'fixtures', 'artifact-presentation.pptx'), path)
  778 | }
  779 | 
  780 | async function openRightWorkspace(page: Page): Promise<void> {
  781 |   const closeToggle = page.getByRole('button', { name: '关闭工作区', exact: true })
  782 |   const openToggle = page.getByRole('button', { name: '打开工作区', exact: true })
  783 |   await expect(openToggle).toBeVisible()
  784 |   await openToggle.click()
  785 |   await expect(closeToggle).toBeVisible()
  786 | }
  787 | 
  788 | async function openWorkspaceMenuItem(page: Page, label: string): Promise<void> {
  789 |   const menuTrigger = page.getByRole('button', { name: 'Open workspace tab', exact: true })
  790 |   if (await menuTrigger.isVisible().catch(() => false)) {
  791 |     await menuTrigger.click()
> 792 |     await page.getByRole('menuitem', { name: new RegExp(`^${label}`) }).click()
      |                                                                         ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  793 |     return
  794 |   }
  795 | 
  796 |   const launcherLabels: Record<string, string> = {
  797 |     Review: '审阅',
  798 |     Terminal: '终端',
  799 |     Browser: '浏览器',
  800 |     Files: 'Open Files'
  801 |   }
  802 |   const launcherLabel = launcherLabels[label] ?? label
  803 |   await page
  804 |     .getByRole('button', {
  805 |       name: label === 'Files' ? launcherLabel : new RegExp(`^${launcherLabel}`)
  806 |     })
  807 |     .click()
  808 | }
  809 | 
  810 | async function expectWorkspaceTab(
  811 |   panel: Locator,
  812 |   name: string,
  813 |   options: { preview: boolean }
  814 | ): Promise<void> {
  815 |   const tab = panel.getByRole('tab', { name, exact: true })
  816 |   await expect(tab).toBeVisible()
  817 |   await expect(tab).toHaveAttribute('data-workspace-tab', 'true')
  818 |   await expect(tab.locator('xpath=..')).toHaveAttribute('data-preview', String(options.preview))
  819 | }
  820 | 
  821 | async function startVisibleTerminalIfAvailable(page: Page): Promise<boolean> {
  822 |   const xterm = page.locator('.xterm')
  823 |   const unavailable = page.getByText(/终端原生模块不可用|无法启动终端|node-pty/u)
  824 |   return Promise.race([
  825 |     xterm.waitFor({ state: 'visible', timeout: 7_500 }).then(() => true),
  826 |     unavailable.waitFor({ state: 'visible', timeout: 7_500 }).then(() => false)
  827 |   ])
  828 | }
  829 | 
  830 | async function activeTerminalSessionId(panel: Locator): Promise<string> {
  831 |   const tabId = await panel
  832 |     .locator('[role="tab"][aria-selected="true"][data-workspace-tab-id^="terminal:"]')
  833 |     .getAttribute('data-workspace-tab-id')
  834 |   if (!tabId?.startsWith('terminal:')) throw new Error('Missing active terminal tab id')
  835 |   return tabId.slice('terminal:'.length)
  836 | }
  837 | 
  838 | async function waitForActiveTerminalSessionChange(
  839 |   panel: Locator,
  840 |   previousSessionId: string
  841 | ): Promise<string> {
  842 |   await expect
  843 |     .poll(async () => activeTerminalSessionId(panel), { timeout: 10_000 })
  844 |     .not.toBe(previousSessionId)
  845 |   return activeTerminalSessionId(panel)
  846 | }
  847 | 
  848 | async function typeVisibleTerminalCommand(page: Page, command: string): Promise<void> {
  849 |   const terminalInput = page.locator('.xterm-helper-textarea').last()
  850 |   await terminalInput.focus()
  851 |   await page.keyboard.type(command)
  852 |   await page.keyboard.press('Enter')
  853 | }
  854 | 
  855 | async function expectTerminalSnapshot(
  856 |   page: Page,
  857 |   sessionId: string,
  858 |   expectedFragments: string[],
  859 |   forbiddenFragments: string[] = []
  860 | ): Promise<void> {
  861 |   await expect
  862 |     .poll(
  863 |       async () =>
  864 |         page.evaluate(async (id) => {
  865 |           const snapshot = await window.desktopApp.workspace.terminal.snapshot({
  866 |             version: 2,
  867 |             sessionId: id
  868 |           })
  869 |           return snapshot.output
  870 |         }, sessionId),
  871 |       { timeout: 10_000 }
  872 |     )
  873 |     .toEqual(expect.stringContaining(expectedFragments.at(-1) ?? ''))
  874 | 
  875 |   const output = await page.evaluate(async (id) => {
  876 |     const snapshot = await window.desktopApp.workspace.terminal.snapshot({
  877 |       version: 2,
  878 |       sessionId: id
  879 |     })
  880 |     return snapshot.output
  881 |   }, sessionId)
  882 |   for (const fragment of expectedFragments) expect(output).toContain(fragment)
  883 |   for (const fragment of forbiddenFragments) expect(output).not.toContain(fragment)
  884 | }
  885 | 
  886 | async function dragActiveTabToPanel(
  887 |   page: Page,
  888 |   sourcePanel: Locator,
  889 |   destinationPanel: Locator
  890 | ): Promise<void> {
  891 |   const sourceTab = sourcePanel.locator('[role="tab"][aria-selected="true"]').first()
  892 |   const sourceBox = await sourceTab.boundingBox()
```