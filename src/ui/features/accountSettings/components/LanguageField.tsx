import {
  Field,
  FieldDescription,
  FieldLabel,
  SelectInput,
} from "@/shared/components";
import { useTranslation } from "react-i18next";

/** Languages with the name their speakers use, whatever language is active. */
const LANGUAGES = [
  { code: "de", name: "Deutsch" },
  { code: "en", name: "English" },
] as const;

/**
 * Switches the interface language at once and keeps it on this device.
 *
 * It is not part of the profile, so it neither waits for "save" nor travels
 * to other devices.
 *
 * @returns The language field.
 */
export function LanguageField() {
  const { i18n, t } = useTranslation();
  return (
    <Field>
      <FieldLabel htmlFor="account-language">
        {t("account.language.label")}
      </FieldLabel>
      <SelectInput
        aria-describedby="account-language-description"
        className="max-w-xs"
        id="account-language"
        onChange={(event) => {
          void i18n.changeLanguage(event.target.value);
        }}
        value={i18n.resolvedLanguage ?? "en"}
      >
        {LANGUAGES.map(({ code, name }) => (
          <option key={code} lang={code} value={code}>
            {name}
          </option>
        ))}
      </SelectInput>
      <FieldDescription id="account-language-description">
        {t("account.language.description")}
      </FieldDescription>
    </Field>
  );
}
