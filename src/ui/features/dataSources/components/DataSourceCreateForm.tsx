import type { SourceProfile } from "@/entities/dataSource";
import {
  Button,
  Field,
  FieldGrid,
  FieldLabel,
  Input,
  SelectInput,
} from "@/shared/components";
import { useState, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";

/** Asks for the profile and name of a new data source. @param props - Offered profiles, request state and the submit callback. @returns A compact form whose name defaults to the profile's name. */
export function DataSourceCreateForm({
  profiles,
  pending,
  failed,
  onSubmit,
}: {
  profiles: SourceProfile[];
  pending: boolean;
  failed: boolean;
  onSubmit: (input: { name: string; profile: string }) => void;
}) {
  const { t } = useTranslation();
  const [profile, setProfile] = useState(profiles[0]?.id ?? "");
  const [name, setName] = useState("");
  const selected = profiles.find((entry) => entry.id === profile);
  const transmission = selected?.issuesCredential ? "api" : "import";
  const label = (id: string, fallback: string) =>
    t(`dataSources.profiles.${id}.name`, { defaultValue: fallback });
  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const fallback =
      profiles.find((entry) => entry.id === profile)?.displayName ?? profile;
    onSubmit({ name: name.trim() || label(profile, fallback), profile });
    setName("");
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <FieldGrid columns={4}>
        <Field>
          <FieldLabel htmlFor="source-transmission">
            {t("tabsDesign.transmission")}
          </FieldLabel>
          <SelectInput
            id="source-transmission"
            value={transmission}
            onChange={(event) => {
              const next = profiles.find(
                (entry) =>
                  entry.issuesCredential === (event.target.value === "api"),
              );
              if (next) setProfile(next.id);
            }}
          >
            <option
              value="api"
              disabled={!profiles.some((entry) => entry.issuesCredential)}
            >
              {t("tabsDesign.apiTransmission")}
            </option>
            <option
              value="import"
              disabled={!profiles.some((entry) => !entry.issuesCredential)}
            >
              {t("tabsDesign.historyTransmission")}
            </option>
          </SelectInput>
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor="data-source-profile">
            {t("dataSources.profile")}
          </FieldLabel>
          <SelectInput
            id="data-source-profile"
            onChange={(event) => {
              setProfile(event.target.value);
            }}
            value={profile}
          >
            {profiles
              .filter(
                (entry) => entry.issuesCredential === (transmission === "api"),
              )
              .map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {label(entry.id, entry.displayName)}
                </option>
              ))}
          </SelectInput>
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor="data-source-name">
            {t("dataSources.name")}
          </FieldLabel>
          <Input
            id="data-source-name"
            onChange={(event) => {
              setName(event.target.value);
            }}
            value={name}
          />
        </Field>
        <Field>
          <FieldLabel>{t("tabsDesign.loggerConnection")}</FieldLabel>
          <p className="flex h-9 items-center text-xs text-muted-foreground">
            {t("tabsDesign.systemLogger")}
          </p>
        </Field>
      </FieldGrid>
      <div className="flex justify-end">
        <Button disabled={pending || !profile} type="submit">
          {pending ? t("setup.dataSource.connecting") : t("dataSources.add")}
        </Button>
      </div>
      {failed ? (
        <p className="text-sm text-destructive sm:basis-full" role="alert">
          {t("dataSources.errors.createDescription")}
        </p>
      ) : null}
    </form>
  );
}
