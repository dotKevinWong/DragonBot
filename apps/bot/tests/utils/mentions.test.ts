import { describe, expect, it } from "vitest";
import { MessagePayload, type MessageTarget } from "discord.js";
import { createClient } from "../../src/client.js";
import { ROLE_AND_USER_MENTIONS, templateMentions } from "../../src/utils/mentions.js";

const ROLE = "300000000000000001";
const USER = "200000000000000001";

describe("which mentions ping", () => {
  it("none by default", () => {
    const target = { client: createClient() } as unknown as MessageTarget;
    for (const message of ["@everyone", { embeds: [] }]) {
      expect(MessagePayload.create(target, message).resolveBody().body).toMatchObject({ allowed_mentions: { parse: [] } });
    }
  });

  it("roles and users in a message staff wrote whole, but not @everyone", () => {
    expect(ROLE_AND_USER_MENTIONS).toEqual({ parse: ["roles", "users"] });
  });

  it("in a template: the roles and users it is written with, and the user it is about, but not @everyone", () => {
    expect(templateMentions(null)).toEqual({ parse: [], roles: [], users: [] });
    expect(templateMentions("Welcome {member}!", ["u1"])).toEqual({ parse: [], roles: [], users: ["u1"] });
    for (const everyone of ["@everyone", "@here"]) {
      expect(templateMentions(`${everyone} {title}`)).toEqual({ parse: [], roles: [], users: [] });
    }
    expect(templateMentions(`<@&${ROLE}> <@&${ROLE}> <@${USER}> <@!${USER}> {title}`, [USER])).toEqual({ parse: [], roles: [ROLE], users: [USER] });
  });
});
