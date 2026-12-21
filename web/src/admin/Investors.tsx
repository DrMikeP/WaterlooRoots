import { useEffect, useState } from 'react'
import { api, type CompanyList } from '../lib/admin'
import Funds from './Funds'

/** Funds, angel networks and programs, and the companies they backed. */
export default function Investors() {
  const [companies, setCompanies] = useState<CompanyList['companies']>([])
  useEffect(() => void api.companies().then((d) => setCompanies(d.companies), () => undefined), [])
  return (
    <div>
      <h1>Investors</h1>
      <Funds companies={companies} />
    </div>
  )
}
