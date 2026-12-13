import { NextPage } from "next";
import Layout from "../components/Layout";
import IrrigationInventoryFeature from "../components/IrrigationInventoryFeature";

const IrrigationSystemsPage: NextPage = () => {
  return (
    <Layout>
      <div className="max-w-7xl mx-auto">
        <IrrigationInventoryFeature />
      </div>
    </Layout>
  );
};

export default IrrigationSystemsPage;
