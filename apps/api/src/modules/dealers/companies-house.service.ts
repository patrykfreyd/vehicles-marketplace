import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import { z } from 'zod';

const CompanySchema = z.object({
  company_name: z.string(),
  company_number: z.string(),
  company_status: z.string(),
});
const normalizedName = (name: string) => name.trim().replace(/\s+/g, ' ').toUpperCase();

@Injectable()
export class CompaniesHouseService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  async verify(number: string, businessName: string) {
    const key = this.config.get('COMPANIES_HOUSE_API_KEY', { infer: true });
    if (!key)
      throw new ServiceUnavailableException(
        'Companies House verification is currently unavailable.',
      );
    let response: Response;
    try {
      response = await fetch(
        'https://api.company-information.service.gov.uk/company/' + encodeURIComponent(number),
        {
          headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') },
          signal: AbortSignal.timeout(10000),
        },
      );
    } catch {
      throw new ServiceUnavailableException('Companies House is temporarily unavailable.');
    }
    if (response.status === 404) throw new BadRequestException('Company number not found.');
    if (!response.ok)
      throw new ServiceUnavailableException('Companies House is temporarily unavailable.');
    const company = CompanySchema.safeParse(await response.json().catch(() => null));
    if (!company.success)
      throw new ServiceUnavailableException('Companies House returned an invalid response.');
    if (
      company.data.company_status !== 'active' ||
      company.data.company_number !== number ||
      normalizedName(company.data.company_name) !== normalizedName(businessName)
    ) {
      throw new BadRequestException(
        'The company number must match an active registered business with your business name.',
      );
    }
  }
}
