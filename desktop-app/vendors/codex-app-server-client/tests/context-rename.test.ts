import { describe, expect, it } from 'vitest';
import { restoreComposerContextInputs } from '../src/utils/context-codec';

describe('stored folder references after the DasWork rename', () => {
    it.each(['dascowork-folder', 'daswork-folder'])('restores the %s marker as a folder', (marker) => {
        const restored = restoreComposerContextInputs([
            { type: 'text', text: `[Folder](</tmp/saved-folder> "${marker}")`, text_elements: [] },
        ]);
        expect(restored).toBe(':folder[Folder]{name=%2Ftmp%2Fsaved-folder}');
    });
});
