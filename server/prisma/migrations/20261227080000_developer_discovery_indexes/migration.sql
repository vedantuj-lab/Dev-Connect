-- Developer Discovery indexes for visibility-scoped filtering, sorting, location lookups, and interests array queries

CREATE INDEX "Profile_visibility_createdAt_idx" ON "Profile"("visibility", "createdAt" DESC);
CREATE INDEX "Profile_visibility_displayName_idx" ON "Profile"("visibility", "displayName");
CREATE INDEX "Profile_visibility_location_idx" ON "Profile"("visibility", "location");
CREATE INDEX "Profile_interests_gin_idx" ON "Profile" USING GIN ("interests");
CREATE INDEX "Skill_name_idx" ON "Skill"("name");
