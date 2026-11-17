import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";
import { useRepo } from "@/lib/store";

/** Saved → building → live / failed, kept distinct for editors. */
export function BuildBadge() {
  const { t } = useI18n();
  const { status } = useRepo();
  const build = status?.build;
  if (!build) {
    return null;
  }
  const title =
    build.error ??
    build.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
  if (build.state === "building") {
    return (
      <Badge variant="warning" className="py-1">
        <LoaderCircle className="size-3 animate-spin" />
        {t("build.building")}
      </Badge>
    );
  }
  if (build.state === "failed") {
    return (
      <Badge variant="destructive" className="py-1" title={title}>
        <CircleAlert className="size-3" />
        {t("build.failed")}
      </Badge>
    );
  }
  if (build.state === "live") {
    return (
      <Badge
        variant="success"
        className="py-1"
        title={build.commit?.slice(0, 8)}
      >
        <CircleCheck className="size-3" />
        {t("build.live")}
      </Badge>
    );
  }
  return null;
}
