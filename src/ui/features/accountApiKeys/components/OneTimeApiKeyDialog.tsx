import { Button, ViewerPanel, Input, Label } from "@/shared/components";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Presents a newly issued secret once and clears it when dismissed. @param props - Ephemeral secret and close callback. @returns One-time secret panel. */
export function OneTimeApiKeyDialog({
  apiKey,
  onClose,
}: {
  apiKey: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  if (!apiKey) return null;
  return (
    <ViewerPanel
      className="border-success/30 bg-success/5"
      title={t("accountApiKeys.secret.title")}
      description={t("accountApiKeys.secret.description")}
    >
      <div className="space-y-2">
        <Label htmlFor="issued-api-key">
          {t("accountApiKeys.secret.label")}
        </Label>
        <Input
          className="font-mono"
          id="issued-api-key"
          readOnly
          value={apiKey ?? ""}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          onClick={() => {
            if (apiKey)
              void navigator.clipboard.writeText(apiKey).then(() => {
                setCopied(true);
              });
          }}
          type="button"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied
            ? t("accountApiKeys.secret.copied")
            : t("accountApiKeys.secret.copy")}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setCopied(false);
            onClose();
          }}
        >
          {t("accountApiKeys.secret.close")}
        </Button>
      </div>
    </ViewerPanel>
  );
}
