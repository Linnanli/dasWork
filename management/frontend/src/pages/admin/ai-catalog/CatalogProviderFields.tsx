import { Button, Form, Select, Spin, Typography } from 'antd';
import { useState } from 'react';
import type { CatalogProvider } from '@/api/enterprise/modelCredentialCatalog';

export function CatalogProviderSelect({
  value,
  onChange,
  providers,
  disabled,
  loading,
  error,
  onReload,
  id
}: {
  value?: string;
  onChange?: (value: string) => void;
  providers?: CatalogProvider[];
  disabled?: boolean;
  loading: boolean;
  error?: string;
  onReload: () => void;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const options: Array<{ value: string; label: string; terms: string; disabled: boolean; provider?: CatalogProvider }> =
    (providers ?? []).map(provider => ({
      value: provider.id,
      label: provider.name,
      terms: [provider.name, provider.nativeName, provider.id, provider.slug].join(' ').toLowerCase(),
      disabled: !provider.available,
      provider
    }));
  if (value && !options.some(option => option.value === value))
    options.unshift({ value, label: value, terms: value.toLowerCase(), disabled: true });
  return (
    <>
      <Select
        id={id}
        aria-label="供应商"
        showSearch={{ filterOption: (search, option) => !!option?.terms.includes(search.trim().toLowerCase()) }}
        open={!disabled && open}
        onFocus={() => setOpen(true)}
        onOpenChange={setOpen}
        onChange={onChange}
        value={value}
        disabled={disabled}
        loading={loading}
        placeholder="选择供应商"
        options={options}
        optionRender={({ data }) => (
          <div>
            <div>{data.label}</div>
            {data.provider && (
              <Typography.Text type="secondary">
                {data.provider.nativeName} · {data.value}
                {data.provider.reason ? ' · ' + data.provider.reason : ''}
              </Typography.Text>
            )}
          </div>
        )}
        notFoundContent={
          <span role="status">
            {loading ? (
              <><Spin size="small" /> 正在读取供应商</>
            ) : error ? '读取供应商失败' : '没有匹配的供应商'}
          </span>
        }
      />
      {error && (
        <Typography.Paragraph type="danger" role="alert">
          {error}{' '}
          <Button type="link" onClick={onReload}>
            重新读取供应商
          </Button>
        </Typography.Paragraph>
      )}
    </>
  );
}
