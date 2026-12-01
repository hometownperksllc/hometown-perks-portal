import { publicWebsite } from "@/lib/portal-environment";
import { redirect } from "next/navigation";

export default function SignupPage() {
  redirect(publicWebsite("/merchant-signup"));
}
