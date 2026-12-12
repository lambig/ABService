<script lang="ts">
  import type { LineDraft } from '$lib/api/distribution-form';
  const {
    value,
    disabled,
    onChange,
  }: {
    readonly value: LineDraft;
    readonly disabled: boolean;
    readonly onChange: (next: LineDraft) => void;
  } = $props();
</script>

<div class="grid gap-3 sm:grid-cols-2">
  <label class="space-y-1">
    <span class="block text-sm">頒価（最小単位の整数）</span>
    <input
      class="border-input bg-background w-full rounded-md border px-3 py-2"
      type="text"
      inputmode="numeric"
      value={value.amount}
      {disabled}
      oninput={(event) => {
        onChange({ ...value, amount: event.currentTarget.value });
      }}
    />
  </label>
  <label class="space-y-1">
    <span class="block text-sm">通貨コード</span>
    <input
      class="border-input bg-background w-full rounded-md border px-3 py-2"
      type="text"
      required
      value={value.currencyCode}
      {disabled}
      oninput={(event) => {
        onChange({ ...value, currencyCode: event.currentTarget.value.toUpperCase() });
      }}
    />
  </label>
  <p class="text-muted-foreground text-sm sm:col-span-2">
    JPYは円単位（500円なら500）。USDはセント単位（5ドルなら500）です。空欄は未定、0は無料です。
  </p>
  <label class="space-y-1 sm:col-span-2">
    <span class="block text-sm">入手方法</span>
    <textarea
      class="border-input bg-background w-full rounded-md border px-3 py-2"
      value={value.acquisitionMethod}
      {disabled}
      oninput={(event) => {
        onChange({ ...value, acquisitionMethod: event.currentTarget.value });
      }}></textarea>
  </label>
</div>
