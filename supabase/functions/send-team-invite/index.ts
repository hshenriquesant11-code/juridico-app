import { handleTeamInvite } from "./handler.ts";

Deno.serve((request) =>
  handleTeamInvite(request, (name) => Deno.env.get(name)),
);
