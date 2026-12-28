import * as migration_20261025_141832_add_seo_audit from './20261025_141832_add_seo_audit';
import * as migration_20261104_003446_full_schema_sync from './20261104_003446_full_schema_sync';
import * as migration_20261104_020403_add_visual_builder_and_basic_blocks from './20261104_020403_add_visual_builder_and_basic_blocks';
import * as migration_20261104_030141_add_html_block from './20261104_030141_add_html_block';
import * as migration_20261104_031712_add_html_sandbox_flag from './20261104_031712_add_html_sandbox_flag';
import * as migration_20261107_002701_add_homepage_blocks from './20261107_002701_add_homepage_blocks';
import * as migration_20261202_000000_add_multi_site from './20261202_000000_add_multi_site';
import * as migration_20261202_120000_scope_content_sites from './20261202_120000_scope_content_sites';
import * as migration_20261202_130000_scope_landing_pages_site from './20261202_130000_scope_landing_pages_site';
import * as migration_20261202_140000_add_site_home_settings from './20261202_140000_add_site_home_settings';
import * as migration_20261209_095000_add_article_full_slug from './20261209_095000_add_article_full_slug';
import * as migration_20261209_144500_add_article_loyalty_guidance from './20261209_144500_add_article_loyalty_guidance';
import * as migration_20261210_090000_pages_template_model from './20261210_090000_pages_template_model';
import * as migration_20261211_120000_article_tags_summary_promo_subscribers from './20261211_120000_article_tags_summary_promo_subscribers';
import * as migration_20261211_130000_add_article_array_uuid from './20261211_130000_add_article_array_uuid';
import * as migration_20261211_140000_add_newsletter_locked_rel from './20261211_140000_add_newsletter_locked_rel';
import * as migration_20261211_150000_fix_article_version_array_tables from './20261211_150000_fix_article_version_array_tables';
import * as migration_20261211_160000_article_text_fields from './20261211_160000_article_text_fields';
import * as migration_20261216_120000_midwife_optional_fields from './20261216_120000_midwife_optional_fields';
import * as migration_20261216_130000_drop_legacy_reviewer_columns from './20261216_130000_drop_legacy_reviewer_columns';
import * as migration_20261227_120000_add_invitations from './20261227_120000_add_invitations';
import * as migration_20261228_120000_add_invitation_fields from './20261228_120000_add_invitation_fields';

export const migrations = [
  {
    up: migration_20261025_141832_add_seo_audit.up,
    down: migration_20261025_141832_add_seo_audit.down,
    name: '20261025_141832_add_seo_audit',
  },
  {
    up: migration_20261104_003446_full_schema_sync.up,
    down: migration_20261104_003446_full_schema_sync.down,
    name: '20261104_003446_full_schema_sync',
  },
  {
    up: migration_20261104_020403_add_visual_builder_and_basic_blocks.up,
    down: migration_20261104_020403_add_visual_builder_and_basic_blocks.down,
    name: '20261104_020403_add_visual_builder_and_basic_blocks',
  },
  {
    up: migration_20261104_030141_add_html_block.up,
    down: migration_20261104_030141_add_html_block.down,
    name: '20261104_030141_add_html_block',
  },
  {
    up: migration_20261104_031712_add_html_sandbox_flag.up,
    down: migration_20261104_031712_add_html_sandbox_flag.down,
    name: '20261104_031712_add_html_sandbox_flag',
  },
  {
    up: migration_20261107_002701_add_homepage_blocks.up,
    down: migration_20261107_002701_add_homepage_blocks.down,
    name: '20261107_002701_add_homepage_blocks'
  },
  {
    up: migration_20261202_000000_add_multi_site.up,
    down: migration_20261202_000000_add_multi_site.down,
    name: '20261202_000000_add_multi_site',
  },
  {
    up: migration_20261202_120000_scope_content_sites.up,
    down: migration_20261202_120000_scope_content_sites.down,
    name: '20261202_120000_scope_content_sites',
  },
  {
    up: migration_20261202_130000_scope_landing_pages_site.up,
    down: migration_20261202_130000_scope_landing_pages_site.down,
    name: '20261202_130000_scope_landing_pages_site',
  },
  {
    up: migration_20261202_140000_add_site_home_settings.up,
    down: migration_20261202_140000_add_site_home_settings.down,
    name: '20261202_140000_add_site_home_settings',
  },
  {
    up: migration_20261209_095000_add_article_full_slug.up,
    down: migration_20261209_095000_add_article_full_slug.down,
    name: '20261209_095000_add_article_full_slug',
  },
  {
    up: migration_20261209_144500_add_article_loyalty_guidance.up,
    down: migration_20261209_144500_add_article_loyalty_guidance.down,
    name: '20261209_144500_add_article_loyalty_guidance',
  },
  {
    up: migration_20261210_090000_pages_template_model.up,
    down: migration_20261210_090000_pages_template_model.down,
    name: '20261210_090000_pages_template_model',
  },
  {
    up: migration_20261211_120000_article_tags_summary_promo_subscribers.up,
    down: migration_20261211_120000_article_tags_summary_promo_subscribers.down,
    name: '20261211_120000_article_tags_summary_promo_subscribers',
  },
  {
    up: migration_20261211_130000_add_article_array_uuid.up,
    down: migration_20261211_130000_add_article_array_uuid.down,
    name: '20261211_130000_add_article_array_uuid',
  },
  {
    up: migration_20261211_140000_add_newsletter_locked_rel.up,
    down: migration_20261211_140000_add_newsletter_locked_rel.down,
    name: '20261211_140000_add_newsletter_locked_rel',
  },
  {
    up: migration_20261211_150000_fix_article_version_array_tables.up,
    down: migration_20261211_150000_fix_article_version_array_tables.down,
    name: '20261211_150000_fix_article_version_array_tables',
  },
  {
    up: migration_20261211_160000_article_text_fields.up,
    down: migration_20261211_160000_article_text_fields.down,
    name: '20261211_160000_article_text_fields',
  },
  {
    up: migration_20261216_120000_midwife_optional_fields.up,
    down: migration_20261216_120000_midwife_optional_fields.down,
    name: '20261216_120000_midwife_optional_fields',
  },
  {
    up: migration_20261216_130000_drop_legacy_reviewer_columns.up,
    down: migration_20261216_130000_drop_legacy_reviewer_columns.down,
    name: '20261216_130000_drop_legacy_reviewer_columns',
  },
  {
    up: migration_20261227_120000_add_invitations.up,
    down: migration_20261227_120000_add_invitations.down,
    name: '20261227_120000_add_invitations',
  },
  {
    up: migration_20261228_120000_add_invitation_fields.up,
    down: migration_20261228_120000_add_invitation_fields.down,
    name: '20261228_120000_add_invitation_fields',
  },
];
