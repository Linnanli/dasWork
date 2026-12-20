import { Select } from 'antd';
import type { NativeAddModelProvider } from '@/api/enterprise/nativeCatalog';

export function CatalogProviderSelect({
  value,
  onChange,
  providers,
  id,
  credential
}: {
  value?: string;
  onChange?: (value?: string) => void;
  providers: NativeAddModelProvider[];
  id?: string;
  credential?: boolean;
}) {
  const options = providers
    .map(item => {
      const compatible = credential && item.provider === 'OpenAI_Compatible';
      const label = compatible ? 'OpenAI 兼容端点' : item.provider_display_name;
      return {
        value: item.provider,
        label,
        terms: [label, item.provider_display_name, item.provider, item.litellm_provider].join(' ').toLowerCase(),
        priority: compatible ? 0 : 1
      };
    })
    .sort((a, b) => a.priority - b.priority || a.label.localeCompare(b.label));

  return (
    <Select
      id={id}
      aria-label="供应商"
      placeholder="选择供应商"
      value={value}
      options={options}
      allowClear={credential}
      onChange={onChange}
      showSearch={{ filterOption: (search, option) => !!option?.terms.includes(search.trim().toLowerCase()) }}
    />
  );
}
