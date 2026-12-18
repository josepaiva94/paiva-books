import type { PaivaBookInstance } from '../types/options';
import type {
  BuiltinToolbarItemId,
  CustomToolbarAction,
  PaivaBookUIController,
  PaivaBookUIOptions,
  PaivaBookUISlots,
  ToolbarItemConfig,
  UISlotContent,
} from '../types/ui';

export type {
  BuiltinToolbarItemId,
  CustomToolbarAction,
  PaivaBookUIController,
  PaivaBookUIOptions,
  PaivaBookUISlots,
  ToolbarItemConfig,
  UISlotContent,
};

export function createDefaultUI(_options: PaivaBookUIOptions = {}): PaivaBookUIController {
  return {
    mount(_host: HTMLElement, _book: PaivaBookInstance): void {
      // Default reader UI implementation scheduled for Phase 4
    },
    update(_patch: Partial<PaivaBookUIOptions>): void {},
    destroy(): void {},
  };
}
